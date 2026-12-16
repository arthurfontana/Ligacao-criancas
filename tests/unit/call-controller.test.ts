import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CallOptions, CallState } from "@/lib/call/api";
import { createCallController, GOODBYE_INSTR, REPEAT_INSTR } from "@/lib/call/controller";
import { ApiError } from "@/lib/call/ndjson";
import { fakeDeps } from "../harness/call/fakes";

const OPTS: CallOptions = {
  codigo: "teste123",
  cfg: { crianca: { nome: "Leo", idade: "5" }, missao: "", personagem: { tipo: "papai-noel" } },
  voz: "PT-BR.Diego",
  tom: 0.88,
  silencioMs: 1100,
  interromper: true,
};

const flush = () => vi.advanceTimersByTimeAsync(0);
const PCM = "AAAAAA==";

async function ready(o: Partial<CallOptions> = {}, d = fakeDeps()) {
  const call = createCallController({ ...OPTS, ...o }, d.deps);
  const states: CallState[] = [];
  call.subscribe((s) => states.push(s));
  const p = call.prepare();
  call.startRinging();
  await p;
  await flush();
  return { call, states, ...d };
}

/** Atende, entrega a saudação e deixa tocar até o fim: fica ouvindo. */
async function connected(o: Partial<CallOptions> = {}, d = fakeDeps()) {
  const r = await ready(o, d);
  r.transport.calls[0].ch.push({ t: "reply", text: "Ho, ho, ho! Olá, Leo!" }, { t: "audio", pcm: PCM }, { t: "end" });
  await flush();
  r.call.answer();
  await vi.advanceTimersByTimeAsync(400);
  r.audio.finishAll();
  await flush();
  return r;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("prepare e saudação", () => {
  it("sessão, microfone pausado e saudação pedida durante o toque; guardada até o Atender", async () => {
    const { call, transport, audio, device } = await ready();
    expect(transport.sessoes[0]).toMatchObject({ codigo: "teste123", voz: "PT-BR.Diego" });
    expect(audio.created).toBe(1);
    expect(audio.rate).toBe(0.88);
    expect(audio.rings).toBe(1);
    expect(device.unlocks).toBe(1);
    expect(audio.micOpened).toBe(true);
    expect(audio.mic.listeningNow).toBe(false);
    expect(call.getState().phase).toBe("tocando");
    expect(transport.calls[0].meta).toMatchObject({ action: "abertura", token: "tk-1", messages: [] });

    transport.calls[0].ch.push({ t: "reply", text: "Ho, ho, ho! Olá, Leo!" }, { t: "audio", pcm: PCM }, { t: "end" });
    await flush();
    expect(call.getState().greetingReady).toBe(true);
    expect(audio.played).toHaveLength(0); // nada toca antes do Atender

    await vi.advanceTimersByTimeAsync(2000 + 1300);
    expect(audio.rings).toBe(2); // o toque continua em laço

    call.answer();
    expect(audio.blips).toEqual([true]);
    expect(call.getState().phase).toBe("conectado");
    expect(call.getState().startedAt).not.toBeNull();
    await vi.advanceTimersByTimeAsync(400);
    expect(audio.played).toHaveLength(1);
    expect(call.getState().mode).toBe("falando");
    expect(call.getState().caption).toBe("Ho, ho, ho! Olá, Leo!");
    expect(audio.mic.listeningNow).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(audio.rings).toBe(2); // parou de tocar no Atender

    audio.finishAll();
    await flush();
    expect(call.getState().mode).toBe("ouvindo");
    expect(call.getState().caption).toBe("");
    expect(call.getState().transcript).toEqual([{ id: 1, role: "assistant", text: "Ho, ho, ho! Olá, Leo!" }]);
  });

  it("Atender antes de a saudação chegar: pensando, e toca assim que chega", async () => {
    const { call, transport, audio } = await ready();
    call.answer();
    await vi.advanceTimersByTimeAsync(400);
    expect(call.getState().mode).toBe("pensando");
    transport.calls[0].ch.push({ t: "reply", text: "Oi!" }, { t: "audio", pcm: PCM });
    await flush();
    expect(audio.played).toHaveLength(1);
    expect(call.getState().mode).toBe("falando");
  });

  it("código errado, limite, configuração e rede viram CallError", async () => {
    const casos: [ApiError | Error, string, boolean][] = [
      [new ApiError("Código de acesso incorreto.", 401), "codigo", false],
      [new ApiError("Muitas ligações nesta hora. Tente mais tarde.", 429), "limite", false],
      [new ApiError("Configuração incompleta.", 500), "config", false],
      [new ApiError("Sem internet", 0), "rede", true],
    ];
    for (const [erro, kind, retryable] of casos) {
      const d = fakeDeps();
      d.transport.setSessao(async () => Promise.reject(erro));
      const call = createCallController(OPTS, d.deps);
      const err = await call.prepare().catch((e) => e);
      expect(err).toMatchObject({ kind, retryable });
      expect(call.getState().error?.kind).toBe(kind);
      expect(call.getState().phase).toBe("idle");
    }
  });

  it("microfone negado: erro microfone e a saudação é cancelada", async () => {
    const d = fakeDeps({ micError: Object.assign(new Error("negado"), { name: "NotAllowedError" }) });
    const call = createCallController(OPTS, d.deps);
    const err = await call.prepare().catch((e) => e);
    await flush();
    expect(err.kind).toBe("microfone");
    expect(err.retryable).toBe(true);
    expect(d.transport.calls[0].signal!.aborted).toBe(true);
  });

  it("navegador sem suporte", async () => {
    const d = fakeDeps();
    d.env.supported = false;
    const call = createCallController(OPTS, d.deps);
    await expect(call.prepare()).rejects.toMatchObject({ kind: "suporte" });
    expect(d.audio.created).toBe(0);
  });

  it("saudação falhou duas vezes: erro provedor (retryable) mesmo tocando; retry pede de novo", async () => {
    const { call, transport } = await ready();
    transport.calls[0].ch.push({ t: "error", stage: "llm", message: "O Papai Noel não conseguiu responder agora." });
    await vi.advanceTimersByTimeAsync(1500);
    expect(transport.calls).toHaveLength(2);
    transport.calls[1].ch.push({ t: "error", stage: "llm", message: "O Papai Noel não conseguiu responder agora." });
    await flush();
    expect(call.getState().error).toMatchObject({ kind: "provedor", retryable: true });
    expect(call.getState().phase).toBe("tocando");
    call.retry();
    await flush();
    expect(call.getState().error).toBeNull();
    expect(transport.calls[2].meta.action).toBe("abertura");
  });
});

describe("conversa", () => {
  it("fala → turno com o WAV; heard, frases e voz; histórico atualizado", async () => {
    const { call, transport, audio } = await connected();
    audio.mic.speak(1500);
    await flush();
    const t = transport.calls[1];
    expect(t.meta.action).toBe("turno");
    expect(t.wav).toBeInstanceOf(Uint8Array);
    expect(t.meta.messages).toEqual([{ role: "assistant", content: "Ho, ho, ho! Olá, Leo!" }]);
    expect(call.getState().mode).toBe("pensando");
    t.ch.push(
      { t: "heard", text: "Eu quero um dinossauro" },
      { t: "reply", text: "Um dinossauro!" },
      { t: "audio", pcm: PCM },
      { t: "reply", text: "Vou anotar." },
      { t: "audio", pcm: PCM },
      { t: "tool", name: "anotar_pedido", descricao: "dinossauro verde" },
      { t: "end" },
    );
    await flush();
    expect(call.getState().pedidos).toEqual(["dinossauro verde"]);
    expect(call.getState().caption).toBe("Um dinossauro!");
    audio.finishChunk();
    expect(call.getState().caption).toBe("Vou anotar.");
    audio.finishChunk();
    await flush();
    expect(call.getState().mode).toBe("ouvindo");
    audio.mic.speak(800);
    await flush();
    expect(transport.calls[2].meta.messages.slice(-2)).toEqual([
      { role: "user", content: "Eu quero um dinossauro" },
      { role: "assistant", content: "Um dinossauro! Vou anotar." },
    ]);
  });

  it("barge-in: a criança fala por 350 ms com o personagem falando → para a voz e cancela o turno", async () => {
    const { call, transport, audio } = await connected();
    audio.mic.speak(1000);
    await flush();
    const t = transport.calls[1];
    t.ch.push(
      { t: "heard", text: "oi" },
      { t: "reply", text: "Que bom ouvir você!" },
      { t: "audio", pcm: PCM },
      { t: "reply", text: "Aqui está nevando." },
    );
    await flush();
    audio.mic.start();
    audio.mic.progress(200);
    expect(t.signal!.aborted).toBe(false);
    audio.mic.progress(360);
    expect(audio.stops).toBeGreaterThan(0);
    expect(t.signal!.aborted).toBe(true);
    const tr = call.getState().transcript.filter((i) => i.role === "assistant");
    expect(tr.at(-2)).toMatchObject({ text: "Que bom ouvir você!" });
    expect(tr.at(-1)).toMatchObject({ text: "Aqui está nevando.", unheard: true });
    audio.mic.end(900);
    await flush();
    const novo = transport.calls[2];
    expect(novo.meta.action).toBe("turno");
    // só a parte ouvida fica no histórico
    expect(novo.meta.messages.slice(-1)).toEqual([{ role: "assistant", content: "Que bom ouvir você!" }]);
  });

  it("eco: fala que começa e termina com o personagem falando (sem interromper) é descartada", async () => {
    const { transport, audio } = await connected({ interromper: false });
    audio.mic.speak(1000);
    await flush();
    transport.calls[1].ch.push({ t: "heard", text: "oi" }, { t: "reply", text: "Ho!" }, { t: "audio", pcm: PCM });
    await flush();
    audio.mic.speak(600, { progress: [400, 600] });
    await flush();
    expect(transport.calls).toHaveLength(2);
    expect(audio.stops).toBe(0);
  });

  it("encerrar_ligacao só encerra depois que a fala termina", async () => {
    const { call, transport, audio, states } = await connected();
    audio.mic.speak(700);
    await flush();
    transport.calls[1].ch.push(
      { t: "heard", text: "tchau" },
      { t: "reply", text: "Tchau, Leo! Feliz Natal!" },
      { t: "audio", pcm: PCM },
      { t: "tool", name: "encerrar_ligacao" },
      { t: "end" },
    );
    await vi.advanceTimersByTimeAsync(5000);
    expect(call.getState().phase).toBe("conectado");
    audio.finishAll();
    await flush();
    expect(call.getState().phase).toBe("encerrando");
    expect(audio.mic.listeningNow).toBe(false);
    await vi.advanceTimersByTimeAsync(1600);
    expect(call.getState().phase).toBe("encerrada");
    expect(call.getState().endReason).toBe("personagem");
    expect(states.at(-1)!.phase).toBe("encerrada");
  });

  it("dois 'não entendi' seguidos com fala longa → pede para repetir", async () => {
    const { transport, audio } = await connected();
    audio.mic.speak(1500);
    await flush();
    transport.calls[1].ch.push({ t: "heard", text: "" }, { t: "end" });
    await flush();
    audio.mic.speak(400); // curta: não conta
    await flush();
    transport.calls[2].ch.push({ t: "heard", text: "" }, { t: "end" });
    await flush();
    audio.mic.speak(1800);
    await flush();
    transport.calls[3].ch.push({ t: "heard", text: "" }, { t: "end" });
    await flush();
    expect(transport.calls[4].meta).toMatchObject({ action: "responder", instrucao: REPEAT_INSTR });
  });

  it("tts-fallback: as frases vão para a voz do aparelho", async () => {
    const { call, transport, audio, device } = await connected();
    audio.mic.speak(900);
    await flush();
    transport.calls[1].ch.push(
      { t: "heard", text: "oi" },
      { t: "tts-fallback" },
      { t: "reply", text: "Ho, ho, ho!" },
      { t: "reply", text: "Tudo bem?" },
      { t: "end" },
    );
    await flush();
    expect(call.getState().deviceVoice).toBe(true);
    expect(device.spoken).toEqual(["Ho, ho, ho!"]);
    expect(call.deviceSpeaking()).toBe(true);
    expect(call.getState().mode).toBe("falando");
    device.finish();
    expect(device.spoken).toEqual(["Ho, ho, ho!", "Tudo bem?"]);
    expect(call.getState().caption).toBe("Tudo bem?");
    device.finish();
    await flush();
    expect(call.deviceSpeaking()).toBe(false);
    expect(call.getState().mode).toBe("ouvindo");
  });
});

describe("painel dos pais", () => {
  it("sayNow interrompe e pede responder com a instrução; addNote vai nas notas; typeForChild usa texto", async () => {
    const { call, transport, audio } = await connected();
    call.addNote("Elogie a salada");
    expect(call.getState().notas).toEqual(["Elogie a salada"]);
    audio.mic.speak(900);
    await flush();
    const t = transport.calls[1];
    expect(t.meta.notas).toEqual(["Elogie a salada"]);
    t.ch.push({ t: "heard", text: "oi" }, { t: "reply", text: "Ho!" }, { t: "audio", pcm: PCM });
    await flush();
    call.sayNow("Fale das renas");
    await flush();
    expect(t.signal!.aborted).toBe(true);
    expect(audio.stops).toBeGreaterThan(0);
    const r = transport.calls[2];
    expect(r.meta).toMatchObject({ action: "responder", instrucao: "Fale das renas", notas: ["Elogie a salada"] });
    expect(r.meta.messages.at(-1)).toEqual({ role: "assistant", content: "Ho!" });
    r.ch.push({ t: "reply", text: "As renas!" }, { t: "audio", pcm: PCM }, { t: "end" });
    await flush();
    audio.finishAll();

    call.typeForChild("Eu gosto de bolo");
    await flush();
    const tx = transport.calls[3];
    expect(tx.meta).toMatchObject({ action: "texto", texto: "Eu gosto de bolo" });
    // a instrução dos pais entrou no histórico, antes da resposta dela
    expect(tx.meta.messages.slice(-2)).toEqual([
      { role: "pais", content: "Fale das renas" },
      { role: "assistant", content: "As renas!" },
    ]);
    tx.ch.push({ t: "heard", text: "Eu gosto de bolo" }, { t: "end" });
    await flush();

    call.askGoodbye();
    await flush();
    expect(transport.calls[4].meta).toMatchObject({ action: "responder", instrucao: GOODBYE_INSTR });
    const pais = call.getState().transcript.filter((i) => i.role === "pais").map((i) => i.text);
    expect(pais).toEqual(["Elogie a salada", "Fale das renas", "Eu gosto de bolo", GOODBYE_INSTR]);
  });
});

describe("tempo, reconexão e desligar", () => {
  it("tempo máximo: despedida automática em max − 60 s (ou metade) e corte em max + 30 s", async () => {
    const d = fakeDeps();
    d.transport.setSessao(async () => ({ token: "tk", expiraEm: 0, maxMinutos: 1, voz: "PT-BR.Diego" }));
    const { call, transport } = await connected({}, d);
    const n = transport.calls.length;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(transport.calls[n].meta).toMatchObject({ action: "responder", instrucao: GOODBYE_INSTR });
    transport.calls[n].ch.push({ t: "reply", text: "Tchau!" }, { t: "end" }); // sem encerrar_ligacao
    await vi.advanceTimersByTimeAsync(60_000);
    expect(call.getState().phase).toBe("encerrada");
    expect(call.getState().endReason).toBe("tempo");
  });

  it("reconexão: queda → 'sinal fraco', 1,5 s, uma nova tentativa com responder (heard já chegou)", async () => {
    const { call, transport, audio } = await connected();
    audio.mic.speak(900);
    await flush();
    transport.calls[1].ch.push({ t: "heard", text: "oi" });
    await flush();
    transport.calls[1].ch.close();
    await flush();
    expect(call.getState().reconnecting).toBe(true);
    await vi.advanceTimersByTimeAsync(1500);
    const r = transport.calls[2];
    expect(r.meta.action).toBe("responder");
    expect(r.meta.messages.at(-1)).toEqual({ role: "user", content: "oi" });
    r.ch.push({ t: "reply", text: "Voltei!" });
    await flush();
    expect(call.getState().reconnecting).toBe(false);
  });

  it("reconexão sem heard reenvia o mesmo WAV; falhou de novo → erro rede, pausado; retry refaz", async () => {
    const { call, transport, audio } = await connected();
    audio.mic.speak(900);
    await flush();
    const wav = transport.calls[1].wav;
    transport.calls[1].ch.push({ t: "error", stage: "rede", message: "caiu" });
    await vi.advanceTimersByTimeAsync(1500);
    expect(transport.calls[2].meta.action).toBe("turno");
    expect(transport.calls[2].wav).toBe(wav);
    transport.calls[2].ch.push({ t: "error", stage: "rede", message: "A conexão caiu. Tente de novo." });
    await flush();
    expect(call.getState().error).toMatchObject({ kind: "rede", retryable: true });
    expect(call.getState().mode).toBe("pausado");
    expect(audio.mic.listeningNow).toBe(false);
    expect(transport.calls).toHaveLength(3);
    call.retry();
    await flush();
    expect(transport.calls[3].wav).toBe(wav);
    expect(audio.mic.listeningNow).toBe(true);
  });

  it("hangup é idempotente e silencioso: nada mais toca nem fala", async () => {
    const { call, transport, audio, device, env, states } = await connected();
    audio.mic.speak(900);
    await flush();
    const t = transport.calls[1];
    t.ch.push({ t: "heard", text: "oi" }, { t: "reply", text: "Ho!" }, { t: "audio", pcm: PCM });
    await flush();
    const played = audio.played.length;
    call.hangup("pais");
    call.hangup("crianca");
    expect(call.getState()).toMatchObject({ phase: "encerrada", endReason: "pais", caption: "" });
    expect(call.getState().endedAt).not.toBeNull();
    expect(t.signal!.aborted).toBe(true);
    expect(transport.fechadas()).toBe(1);
    expect(audio.closed).toBe(true);
    expect(audio.mic.destroyed).toBe(true);
    expect(device.cancels).toBeGreaterThan(0);
    expect(env.released).toBe(1);
    const n = states.length;
    // eventos atrasados, falas e temporizadores não fazem mais nada
    t.ch.push({ t: "audio", pcm: PCM }, { t: "tts-fallback" }, { t: "reply", text: "Ainda?" });
    call.sayNow("x");
    call.typeForChild("y");
    call.answer();
    call.startRinging();
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(audio.played.length).toBe(played);
    expect(device.spoken).toEqual([]);
    expect(transport.calls).toHaveLength(2);
    expect(states.length).toBe(n);
    expect(call.outputLevel()).toBe(0);
  });

  it("recusar encerra sem conversar; resumo usa a credencial", async () => {
    const { call, transport } = await ready();
    call.decline();
    expect(call.getState()).toMatchObject({ phase: "encerrada", endReason: "recusou" });
    expect(transport.calls[0].signal!.aborted).toBe(true);
    await expect(call.fetchSummary()).resolves.toBe("Resumo de teste.");
    expect(transport.resumos[0]).toMatchObject({ token: "tk-1" });
  });

  it("aba escondida pausa o microfone; ao voltar pede a tela acesa de novo", async () => {
    const { call, audio, env } = await connected();
    expect(env.locks).toBe(1);
    env.setVisible(false);
    expect(audio.mic.listeningNow).toBe(false);
    expect(call.getState().mode).toBe("pausado");
    env.setVisible(true);
    await flush();
    expect(audio.mic.listeningNow).toBe(true);
    expect(env.locks).toBe(2);
  });

  it("registro técnico sem o texto da conversa", async () => {
    const { call, transport, audio } = await connected();
    audio.mic.speak(900);
    await flush();
    transport.calls[1].ch.push({ t: "heard", text: "segredo da criança" }, { t: "reply", text: "resposta secreta" }, { t: "end" });
    await flush();
    const log = call.log().join("\n");
    expect(log).toContain("sessão aceita");
    expect(log).not.toContain("segredo");
    expect(log).not.toContain("secreta");
  });
});
