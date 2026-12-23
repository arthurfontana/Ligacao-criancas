import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CallOptions } from "@/lib/call/api";
import type { AudioOut } from "@/lib/call/audio-out";
import { AGUARDO_MAX_MS, CLOSE_DELAY_MS, ECO_MS, createCallController, type CallDeps } from "@/lib/call/controller";
import { ApiError, type ClientEvent, type RealtimeLink, type ServerEvent } from "@/lib/call/link";
import { VOLTOU, atendeu, legendaDe, lerDesfecho, pedidoDespedida } from "@/lib/call/protocol";
import type { SessaoPedido, SessaoResposta } from "@/lib/types";

const ATENDEU = atendeu(null);
const GOODBYE_INSTR = pedidoDespedida(null);

// O controlador com uma conexão FALSA: os eventos da OpenAI são injetados à mão. Nada sai da máquina.

const OPTS: CallOptions = {
  codigo: "teste123",
  cfg: { crianca: { nome: "Leo", idade: "5" }, missao: "", personagem: { tipo: "papai-noel" } },
  voz: { voz: "cedar", velocidade: 0.95, paciencia: "alta", interromper: true },
};

type FakeLink = RealtimeLink & { sent: ClientEvent[]; emit(...ev: ServerEvent[]): void; drop(): void; closed: boolean };

function fakeLink(): FakeLink {
  let onEv: (e: ServerEvent) => void = () => {};
  let onSt: (s: "caiu") => void = () => {};
  const l: FakeLink = {
    audio: {} as MediaStream,
    sent: [],
    closed: false,
    send: (e) => void l.sent.push(e),
    onEvent: (fn) => void (onEv = fn),
    onStatus: (fn) => void (onSt = fn),
    close: () => void (l.closed = true),
    emit: (...evs) => evs.forEach((e) => onEv(e)),
    drop: () => onSt("caiu"),
  };
  return l;
}

const RESPOSTA: SessaoResposta = { sdp: "", simulado: true, token: "tk-1", expiraEm: 0, maxMinutos: 10, inicio: 0, modelo: "gpt-realtime-2.1-mini" };

function fakeDeps(over: { mic?: () => Promise<MediaStream>; connect?: CallDeps["connect"] } = {}) {
  const track = { enabled: true, stop: vi.fn() };
  const mic = { getAudioTracks: () => [track], getTracks: () => [track] } as unknown as MediaStream;
  const links: FakeLink[] = [];
  const pedidos: Omit<SessaoPedido, "sdp">[] = [];
  const audio = { attached: 0, unlocks: 0, closed: false, nivel: 0, falando: [] as boolean[] };
  const env = { vibrations: 0 };
  const deps: CallDeps = {
    createAudio: (): AudioOut => ({
      ctx: null,
      attach: () => void audio.attached++,
      unlock: () => void audio.unlocks++,
      speaking: (on) => void audio.falando.push(on),
      saida: () => "alto-falante",
      trocar: () => "elemento",
      level: () => audio.nivel,
      close: () => void (audio.closed = true),
    }),
    getMic: over.mic ?? (async () => mic),
    connect:
      over.connect ??
      (async (p) => {
        pedidos.push(p);
        const l = fakeLink();
        links.push(l);
        return { link: l, resposta: { ...RESPOSTA, token: `tk-${links.length}` } };
      }),
    summary: async () => "Resumo.",
    clock: { now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>) },
    env: { supported: () => true, vibrate: () => void env.vibrations++, wakeLock: async () => null, onVisibility: () => () => {} },
  };
  return { deps, links, pedidos, track, audio, env };
}

const flush = () => vi.advanceTimersByTimeAsync(0);
const tipos = (l: FakeLink) => l.sent.map((e) => e.type);
const textoDe = (e: ClientEvent) => ((e.item as { content?: { text?: string }[] })?.content?.[0]?.text ?? "") as string;
const done = (status = "completed", output: unknown[] = [{ type: "message", role: "assistant" }]): ServerEvent => ({ type: "response.done", response: { id: "r", status, output } });

/** O personagem diz `texto` do começo ao fim (como a OpenAI manda pelo canal de dados). */
function fala(l: FakeLink, texto: string, output?: unknown[]) {
  l.emit(
    { type: "response.created", response: { id: "r" } },
    { type: "output_audio_buffer.started" },
    { type: "response.output_audio_transcript.delta", delta: texto },
    { type: "response.output_audio_transcript.done", transcript: texto },
    done("completed", output),
    { type: "output_audio_buffer.stopped" },
  );
}

async function pronta(d = fakeDeps()) {
  const call = createCallController(OPTS, d.deps);
  const p = call.prepare();
  call.startRinging();
  await p;
  return { call, ...d, link: d.links[0] };
}

async function conversando(d = fakeDeps()) {
  const r = await pronta(d);
  r.call.answer();
  await vi.advanceTimersByTimeAsync(400);
  fala(r.link, "Ho, ho, ho! Olá, Leo!");
  await flush();
  return r;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("preparar, tocar e atender", () => {
  it("microfone mudo durante o toque; conecta com o código; cumprimenta só depois do Atender", async () => {
    const { call, link, track, pedidos, audio, env } = await pronta();
    expect(pedidos[0]).toMatchObject({ codigo: "teste123", voz: OPTS.voz });
    expect(track.enabled).toBe(false);
    expect(call.getState()).toMatchObject({ phase: "tocando", greetingReady: true, simulado: true });
    expect(audio.attached).toBe(1);
    expect(env.vibrations).toBe(1);
    expect(link.sent).toHaveLength(0); // ninguém fala antes do Atender

    call.answer();
    expect(call.getState().phase).toBe("conectado");
    expect(audio.unlocks).toBe(1);
    await vi.advanceTimersByTimeAsync(400);
    expect(track.enabled).toBe(true);
    expect(tipos(link)).toEqual(["conversation.item.create", "response.create"]);
    expect(textoDe(link.sent[0])).toBe(ATENDEU);
    expect(call.getState().mode).toBe("pensando");

    link.emit({ type: "response.created", response: { id: "r" } }, { type: "output_audio_buffer.started" }, { type: "response.output_audio_transcript.delta", delta: "Ho, ho, ho!" });
    expect(call.getState()).toMatchObject({ mode: "falando", caption: "Ho, ho, ho!" });
    link.emit(done(), { type: "output_audio_buffer.stopped" });
    expect(call.getState()).toMatchObject({ mode: "ouvindo", caption: "" });
    expect(call.getState().transcript).toEqual([{ id: 1, role: "assistant", text: "Ho, ho, ho!" }]);
    expect(audio.falando).toEqual([true, false]); // a saída vigia se o som está mesmo saindo
    expect(call.log().some((l) => l.includes("som pelo alto-falante"))).toBe(true);
    expect(env.vibrations).toBe(1); // o toque parou no Atender
  });

  it("código errado, limite, configuração e rede viram CallError; microfone negado também", async () => {
    const casos: [Error, string][] = [
      [new ApiError(401, "Código de acesso incorreto."), "codigo"],
      [new ApiError(429, "Muitas ligações."), "limite"],
      [new ApiError(500, "Configuração incompleta."), "config"],
      [new ApiError(0, "Sem internet"), "rede"],
      [new ApiError(502, "A OpenAI recusou."), "provedor"],
    ];
    for (const [erro, kind] of casos) {
      const call = createCallController(OPTS, fakeDeps({ connect: async () => Promise.reject(erro) }).deps);
      expect(await call.prepare().catch((e) => e)).toMatchObject({ kind });
      expect(call.getState().error?.kind).toBe(kind);
    }
    const negado = fakeDeps({ mic: async () => Promise.reject(Object.assign(new Error("x"), { name: "NotAllowedError" })) });
    const call = createCallController(OPTS, negado.deps);
    const e = await call.prepare().catch((x) => x);
    expect(e).toMatchObject({ kind: "microfone", retryable: true });
    expect(negado.pedidos).toHaveLength(0); // sem microfone, nem abre a sessão
  });

  it("Recusar encerra sem conversar e fecha tudo", async () => {
    const { call, link, track, audio } = await pronta();
    call.decline();
    expect(call.getState()).toMatchObject({ phase: "encerrada", endReason: "recusou" });
    expect(link.closed).toBe(true);
    expect(track.stop).toHaveBeenCalled();
    expect(audio.closed).toBe(true);
  });
});

describe("conversa", () => {
  it("fala da criança: placeholder, transcrição e modos", async () => {
    const { call, link } = await conversando();
    link.emit({ type: "input_audio_buffer.speech_started" });
    expect(call.getState().mode).toBe("ouvindo");
    link.emit({ type: "input_audio_buffer.speech_stopped" }, { type: "input_audio_buffer.committed", item_id: "it1" });
    expect(call.getState().mode).toBe("pensando");
    expect(call.getState().transcript.at(-1)).toMatchObject({ role: "user", text: "…" });
    link.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: "it1", transcript: " quero um dinossauro " });
    expect(call.getState().transcript.at(-1)).toMatchObject({ role: "user", text: "quero um dinossauro" });
    // o modelo achou que ela não terminou: volta a ouvir sozinho
    await vi.advanceTimersByTimeAsync(AGUARDO_MAX_MS + 10);
    expect(call.getState().mode).toBe("ouvindo");
  });

  it("interrupção: a parte não ouvida fica marcada", async () => {
    const { call, link } = await conversando();
    link.emit({ type: "response.created", response: { id: "r2" } }, { type: "output_audio_buffer.started" }, { type: "response.output_audio_transcript.delta", delta: "Era uma vez" });
    link.emit({ type: "input_audio_buffer.speech_started" }, { type: "output_audio_buffer.cleared" }, done("cancelled"));
    expect(call.getState().transcript.at(-1)).toMatchObject({ role: "assistant", text: "Era uma vez", unheard: true });
    expect(call.log().some((l) => l.includes("interrompido pela criança"))).toBe(true);
  });

  it("anotar_pedido: guarda sem repetir e responde à ferramenta; sem fala, pede para continuar", async () => {
    const { call, link } = await conversando();
    const pedido = (id: string) => ({ type: "function_call", name: "anotar_pedido", call_id: id, arguments: '{"descricao":"dinossauro verde"}' });
    fala(link, "Que legal!", [{ type: "message", role: "assistant" }, pedido("c1")]);
    link.sent.length = 0;
    link.emit(done("completed", [pedido("c2")]));
    expect(call.getState().pedidos).toEqual(["dinossauro verde"]);
    expect(link.sent.map((e) => e.type)).toEqual(["conversation.item.create", "response.create"]);
    expect((link.sent[0].item as { type: string; call_id: string }).call_id).toBe("c2");
  });

  it("encerrar_ligacao: despede-se, espera o áudio acabar e desliga", async () => {
    const { call, link } = await conversando();
    link.emit(
      { type: "response.created", response: { id: "r3" } },
      { type: "output_audio_buffer.started" },
      { type: "response.output_audio_transcript.done", transcript: "Feliz Natal, Leo!" },
      done("completed", [{ type: "message", role: "assistant" }, { type: "function_call", name: "encerrar_ligacao", call_id: "c9", arguments: "{}" }]),
    );
    await vi.advanceTimersByTimeAsync(1000);
    expect(call.getState().phase).toBe("conectado"); // ainda falando
    link.emit({ type: "output_audio_buffer.stopped" });
    expect(call.getState().phase).toBe("encerrando");
    await vi.advanceTimersByTimeAsync(CLOSE_DELAY_MS + 10);
    expect(call.getState()).toMatchObject({ phase: "encerrada", endReason: "personagem" });
    expect(link.closed).toBe(true);
  });

  it("resposta que falha duas vezes vira erro com o nome do personagem", async () => {
    const { call, link } = await conversando();
    link.emit(done("failed", []));
    expect(call.getState().error).toBeNull();
    link.emit(done("failed", []));
    expect(call.getState().error).toMatchObject({ kind: "provedor", message: "O Papai Noel não conseguiu responder agora." });
  });
});

describe("painel dos pais e tempo", () => {
  it("falar agora interrompe; próximas respostas vira nota; despedida; texto pela criança", async () => {
    const { call, link } = await conversando();
    link.emit({ type: "response.created", response: { id: "r4" } }, { type: "output_audio_buffer.started" });
    link.sent.length = 0;
    call.sayNow("Pergunte da escola");
    expect(tipos(link)).toEqual(["response.cancel", "output_audio_buffer.clear", "conversation.item.create", "response.create"]);
    expect(textoDe(link.sent[2])).toBe("[INSTRUÇÃO DOS PAIS] Pergunte da escola");

    link.sent.length = 0;
    call.addNote("Elogie a salada");
    expect(call.getState().notas).toEqual(["Elogie a salada"]);
    expect(tipos(link)).toEqual(["conversation.item.create"]);
    expect(textoDe(link.sent[0])).toContain("Nas próximas respostas");

    link.emit({ type: "output_audio_buffer.stopped" }, done());
    link.sent.length = 0;
    call.askGoodbye();
    expect(textoDe(link.sent[0])).toBe(`[INSTRUÇÃO DOS PAIS] ${GOODBYE_INSTR}`);

    link.sent.length = 0;
    call.typeForChild("Eu comi tudo!");
    expect((link.sent[0].item as { role: string }).role).toBe("user");
    expect(call.getState().transcript.map((t) => t.role)).toEqual(["assistant", "pais", "pais", "pais", "user"]);
  });

  it("perto do fim pede a despedida (esperando a fala acabar) e corta 30 s depois do máximo", async () => {
    const { call, link } = await conversando();
    link.emit({ type: "response.created", response: { id: "r5" } }, { type: "output_audio_buffer.started" });
    link.sent.length = 0;
    await vi.advanceTimersByTimeAsync(9 * 60_000);
    expect(call.getState().transcript.at(-1)).toMatchObject({ role: "aviso" });
    expect(link.sent).toHaveLength(0); // não corta a fala no meio
    link.emit(done(), { type: "output_audio_buffer.stopped" });
    expect(textoDe(link.sent.find((e) => e.type === "conversation.item.create")!)).toContain(GOODBYE_INSTR);
    await vi.advanceTimersByTimeAsync(60_000 + 30_000);
    expect(call.getState()).toMatchObject({ phase: "encerrada", endReason: "tempo" });
  });
});

describe("despedida no fim do tempo", () => {
  const despedidasPedidas = (l: FakeLink) => l.sent.filter((e) => textoDe(e).includes(GOODBYE_INSTR)).length;

  it("a criança corta a despedida: pede de novo depois da próxima resposta", async () => {
    const { call, link } = await conversando();
    await vi.advanceTimersByTimeAsync(9 * 60_000);
    expect(despedidasPedidas(link)).toBe(1);
    // a criança fala por cima da despedida
    link.emit({ type: "response.created", response: { id: "d1" } }, { type: "output_audio_buffer.started" }, { type: "input_audio_buffer.speech_started" }, { type: "output_audio_buffer.cleared" }, done("cancelled"));
    link.emit({ type: "input_audio_buffer.speech_stopped" });
    expect(despedidasPedidas(link)).toBe(1); // não fala por cima dela
    fala(link, "Que legal!"); // ele respondeu à criança, sem se despedir
    expect(despedidasPedidas(link)).toBe(2);
    fala(link, "Tchau, Leo! Feliz Natal!", [{ type: "message", role: "assistant" }]); // despediu-se sem chamar a ferramenta
    expect(call.getState().phase).toBe("encerrando");
    await vi.advanceTimersByTimeAsync(CLOSE_DELAY_MS + 10);
    expect(call.getState()).toMatchObject({ phase: "encerrada", endReason: "personagem" });
  });
});

describe("reconexão", () => {
  it("conexão caiu: reconecta com a credencial, o histórico e as notas, e continua de onde parou", async () => {
    const { call, link, links, pedidos } = await conversando();
    call.addNote("Fale das renas");
    link.drop();
    expect(call.getState()).toMatchObject({ reconnecting: true, mode: "pausado" });
    await vi.advanceTimersByTimeAsync(1600);
    expect(links).toHaveLength(2);
    expect(link.closed).toBe(true);
    expect(pedidos[1]).toMatchObject({ token: "tk-1", notas: ["Fale das renas"] });
    expect(pedidos[1].historico?.[0]).toEqual({ role: "assistant", content: "Ho, ho, ho! Olá, Leo!" });
    expect(textoDe(links[1].sent[0])).toBe(VOLTOU);
    expect(call.getState().reconnecting).toBe(false);
    link.emit(done("failed", []), done("failed", []));
    expect(call.getState().error).toBeNull(); // eventos da conexão antiga são ignorados
  });
});

describe("protocolo", () => {
  it("lerDesfecho e legendaDe", () => {
    const d = lerDesfecho(done("completed", [{ type: "function_call", name: "anotar_pedido", call_id: "a", arguments: "{quebrado" }, { type: "function_call", name: "x", call_id: "b" }]));
    expect(d).toMatchObject({ falou: false, ferramentas: [], outrasChamadas: ["a", "b"] });
    expect(legendaDe("curta")).toBe("curta");
    const longa = `${"Primeira frase bem comprida que vai sumir da legenda. ".repeat(3)}Fim da fala aqui, Leo!`;
    expect(legendaDe(longa).length).toBeLessThanOrEqual(140);
    expect(legendaDe(longa).endsWith("Fim da fala aqui, Leo!")).toBe(true);
  });
});

describe("personagem com foto", () => {
  it("a saudação e a despedida dizem quem ele é e não citam o Papai Noel nem o Natal", () => {
    for (const t of [atendeu("Capitão Trovão"), pedidoDespedida("Capitão Trovão")]) {
      expect(t).toContain("Capitão Trovão");
      expect(t).not.toMatch(/Papai Noel|Natal/);
    }
  });
});

describe("viva-voz", () => {
  it("o microfone fecha enquanto o personagem fala e reabre logo depois", async () => {
    const d = fakeDeps();
    const call = createCallController({ ...OPTS, vivaVoz: true }, d.deps);
    await call.prepare();
    call.answer();
    await vi.advanceTimersByTimeAsync(400);
    expect(d.track.enabled).toBe(false); // espera a saudação
    fala(d.links[0], "Oi!");
    await vi.advanceTimersByTimeAsync(ECO_MS);
    expect(d.track.enabled).toBe(true);
    d.links[0].emit({ type: "response.created", response: { id: "r" } }, { type: "output_audio_buffer.started" });
    expect(d.track.enabled).toBe(false);
    d.links[0].emit(done(), { type: "output_audio_buffer.stopped" });
    expect(d.track.enabled).toBe(false);
    await vi.advanceTimersByTimeAsync(ECO_MS);
    expect(d.track.enabled).toBe(true);
    call.hangup();
  });
});
