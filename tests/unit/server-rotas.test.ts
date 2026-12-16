import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversaCfg, Fala, LiveEvent, TurnoMeta } from "@/lib/types";
import { encodeWav } from "@/lib/wav";
import { POST as sessaoPOST } from "@/app/api/sessao/route";
import { POST as turnoPOST } from "@/app/api/turno/route";
import { POST as vozesPOST } from "@/app/api/vozes/route";
import { POST as vozTestePOST } from "@/app/api/voz-teste/route";
import { POST as resumoPOST } from "@/app/api/resumo/route";
import { signCallToken } from "@/lib/server/auth";
import { authSecret } from "@/lib/server/env";
import { tempos } from "@/lib/server/http";
import { AIError } from "@/lib/server/nvidia";
import { setProviderForTests, type Provider } from "@/lib/server/provider";
import { _resetLimits } from "@/lib/server/ratelimit";
import { FALAS_CRIANCA } from "@/lib/server/mock-provider";

const NOMES = ["APP_ACCESS_CODE", "APP_PASSWORD", "AUTH_SECRET", "NVIDIA_API_KEY", "CALL_MAX_MINUTES", "SANTA_VOICE", "LIVE_MOCK", "VERCEL_ENV"];
let salvo: Record<string, string | undefined>;
let ipN = 0;
let ip = "";

beforeEach(() => {
  salvo = Object.fromEntries(NOMES.map((k) => [k, process.env[k]]));
  for (const k of NOMES) delete process.env[k];
  process.env.APP_ACCESS_CODE = "teste123";
  process.env.LIVE_MOCK = "1";
  tempos.codigoErradoMs = 0;
  _resetLimits();
  setProviderForTests(null);
  ip = `10.0.0.${++ipN}`;
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => {
  for (const k of NOMES) if (salvo[k] === undefined) delete process.env[k];
  else process.env[k] = salvo[k];
  setProviderForTests(null);
  vi.restoreAllMocks();
});

const cfg: ConversaCfg = { crianca: { nome: "Lucas", idade: "5" }, missao: "", personagem: { tipo: "papai-noel" } };
const headers = (extra: Record<string, string> = {}) => ({ "x-forwarded-for": `${ip}, 1.1.1.1`, ...extra });
const jsonReq = (url: string, body: unknown, extra?: Record<string, string>) =>
  new Request(`http://x${url}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers(extra) } });
const lines = async (res: Response): Promise<LiveEvent[]> =>
  (await res.text())
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
const tipos = (ev: LiveEvent[]) => ev.map((e) => e.t);
const replies = (ev: LiveEvent[]) => ev.flatMap((e) => (e.t === "reply" ? [e.text] : []));

async function token(): Promise<string> {
  const res = await sessaoPOST(jsonReq("/api/sessao", { codigo: "teste123", cfg }));
  expect(res.status).toBe(200);
  return (await res.json()).token;
}

const fala = (v: number, n = 16000) => encodeWav(new Float32Array(n).fill(v), 16000);
function turnoReq(meta: Partial<TurnoMeta>, audio?: Uint8Array | Blob, extra?: Record<string, string>) {
  const fd = new FormData();
  fd.set("meta", JSON.stringify({ cfg, voz: "PT-BR.Diego", messages: [], ...meta }));
  if (audio) fd.set("audio", audio instanceof Blob ? audio : new Blob([audio as BlobPart], { type: "audio/wav" }), "fala.wav");
  return new Request("http://x/api/turno", { method: "POST", body: fd, headers: headers(extra) });
}

/** Provedor falso controlável. */
function fake(over: Partial<Provider> = {}): Provider & { calls: Record<string, unknown[][]> } {
  const calls: Record<string, unknown[][]> = { transcribe: [], reply: [], synthesize: [], complete: [] };
  const p: Provider = {
    transcribe: async (...a) => (calls.transcribe.push(a), "oi"),
    reply: async function* (...a) {
      calls.reply.push(a);
      yield "Olá! Tudo ";
      yield "bem?";
    },
    complete: async (...a) => (calls.complete.push(a), "Resumo."),
    synthesize: async function* (...a) {
      calls.synthesize.push(a);
      yield Buffer.alloc(4, 1);
      yield Buffer.alloc(6, 1);
    },
    listVoices: async () => ["PT-BR.Diego"],
    ...over,
  };
  const wrapped = { ...p, calls } as Provider & { calls: Record<string, unknown[][]> };
  for (const k of ["transcribe", "reply", "synthesize", "complete"] as const) {
    if (over[k]) {
      const orig = over[k] as (...a: unknown[]) => unknown;
      (wrapped as unknown as Record<string, unknown>)[k] = (...a: unknown[]) => (calls[k].push(a), orig(...a));
    }
  }
  setProviderForTests(wrapped);
  return wrapped;
}

describe("/api/sessao", () => {
  it("código certo: credencial, tempo máximo e voz", async () => {
    process.env.CALL_MAX_MINUTES = "0.3";
    const res = await sessaoPOST(jsonReq("/api/sessao", { codigo: "teste123", cfg, voz: "PT-BR.Louise" }));
    expect(res.status).toBe(200);
    const b = await res.json();
    expect(b.maxMinutos).toBe(0.3);
    expect(b.voz).toBe("PT-BR.Louise");
    expect(typeof b.token).toBe("string");
    expect(b.expiraEm).toBeGreaterThan(Date.now() + 18_000);
    const ruim = await (await sessaoPOST(jsonReq("/api/sessao", { codigo: "teste123", cfg, voz: "Zeca" }))).json();
    expect(ruim.voz).toBe("PT-BR.Diego");
  });

  it("código errado: 401 com espera; 10 erros na hora: 429 sem comparar", async () => {
    tempos.codigoErradoMs = 30;
    const t0 = Date.now();
    const res = await sessaoPOST(jsonReq("/api/sessao", { codigo: "errado", cfg }));
    expect(Date.now() - t0).toBeGreaterThanOrEqual(25);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Código de acesso incorreto." });
    tempos.codigoErradoMs = 0;
    for (let i = 0; i < 9; i++) expect((await sessaoPOST(jsonReq("/api/sessao", { codigo: "errado", cfg }))).status).toBe(401);
    const bloq = await sessaoPOST(jsonReq("/api/sessao", { codigo: "teste123", cfg }));
    expect(bloq.status).toBe(429);
  });

  it("20 ligações por hora por IP", async () => {
    for (let i = 0; i < 20; i++) expect((await sessaoPOST(jsonReq("/api/sessao", { codigo: "teste123", cfg }))).status).toBe(200);
    const res = await sessaoPOST(jsonReq("/api/sessao", { codigo: "teste123", cfg }));
    expect(res.status).toBe(429);
    expect((await res.json()).error).toBe("Muitas ligações nesta hora. Tente mais tarde.");
  });

  it("configuração incompleta: 500 (sem código; ou sem chave fora do simulado)", async () => {
    delete process.env.APP_ACCESS_CODE;
    let res = await sessaoPOST(jsonReq("/api/sessao", { codigo: "x", cfg }));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("Configuração incompleta: defina APP_ACCESS_CODE (ou APP_PASSWORD) e NVIDIA_API_KEY na Vercel.");
    process.env.APP_PASSWORD = "senha-br";
    expect((await sessaoPOST(jsonReq("/api/sessao", { codigo: "senha-br", cfg }))).status).toBe(200);
    delete process.env.LIVE_MOCK;
    res = await sessaoPOST(jsonReq("/api/sessao", { codigo: "senha-br", cfg }));
    expect(res.status).toBe(500);
    process.env.LIVE_MOCK = "1";
    process.env.VERCEL_ENV = "production"; // simulado é ignorado em produção
    expect((await sessaoPOST(jsonReq("/api/sessao", { codigo: "senha-br", cfg }))).status).toBe(500);
  });

  it("pedido inválido ou campos grandes demais: 400", async () => {
    expect((await sessaoPOST(new Request("http://x/api/sessao", { method: "POST", body: "{", headers: headers() }))).status).toBe(400);
    const grande = { ...cfg, crianca: { nome: "x".repeat(41) } };
    expect((await sessaoPOST(jsonReq("/api/sessao", { codigo: "teste123", cfg: grande }))).status).toBe(400);
    expect((await sessaoPOST(jsonReq("/api/sessao", { codigo: "teste123", cfg: { ...cfg, missao: "x".repeat(1501) } }))).status).toBe(400);
  });
});

describe("/api/turno com o provedor simulado", () => {
  it("abertura: reply e áudio frase a frase, end; o histórico do navegador é ignorado", async () => {
    const tk = await token();
    const ev = await lines(await turnoPOST(turnoReq({ action: "abertura", token: tk, messages: [{ role: "assistant", content: "INJETADO" }] })));
    expect(replies(ev)).toEqual(["Ho, ho, ho!", "Olá, Lucas!", "Que alegria falar com você.", "Como você está?"]);
    expect(ev.at(-1)).toEqual({ t: "end" });
    // cada reply é seguido do seu áudio
    const t = tipos(ev);
    expect(t[0]).toBe("reply");
    expect(t[1]).toBe("audio");
    for (let i = 0; i < t.length - 1; i++) if (t[i] === "reply") expect(t[i + 1]).toBe("audio");
  });

  it("turno: as falas simuladas seguem o histórico, com ferramentas", async () => {
    const tk = await token();
    const hist: Fala[] = [{ role: "assistant", content: "Olá!" }];
    const esperado = [
      { heard: FALAS_CRIANCA[0], frases: 4, tools: [] as LiveEvent[] },
      { heard: FALAS_CRIANCA[1], frases: 3, tools: [{ t: "tool", name: "anotar_pedido", descricao: "dinossauro verde que ruge" }] },
      { heard: FALAS_CRIANCA[2], frases: 3, tools: [] },
      { heard: FALAS_CRIANCA[3], frases: 2, tools: [{ t: "tool", name: "encerrar_ligacao" }] },
    ];
    for (const e of esperado) {
      const ev = await lines(await turnoPOST(turnoReq({ action: "turno", token: tk, messages: hist }, fala(0.1))));
      expect(ev[0]).toEqual({ t: "heard", text: e.heard });
      expect(replies(ev)).toHaveLength(e.frases);
      expect(replies(ev).join(" ")).not.toMatch(/\[|\]/);
      expect(ev.filter((x) => x.t === "tool")).toEqual(e.tools);
      expect(ev.at(-1)).toEqual({ t: "end" });
      hist.push({ role: "user", content: e.heard }, { role: "assistant", content: replies(ev).join(" ") });
    }
  });

  it("silêncio: heard vazio e end, sem chamar o modelo", async () => {
    const tk = await token();
    expect(await lines(await turnoPOST(turnoReq({ action: "turno", token: tk }, fala(0))))).toEqual([{ t: "heard", text: "" }, { t: "end" }]);
  });

  it("texto digitado pelos pais pela criança", async () => {
    const tk = await token();
    const ev = await lines(await turnoPOST(turnoReq({ action: "texto", token: tk, texto: "Quero um dinossauro" })));
    expect(ev[0]).toEqual({ t: "heard", text: "Quero um dinossauro" });
    expect(ev.some((e) => e.t === "tool" && e.name === "anotar_pedido")).toBe(true);
  });

  it("responder com instrução dos pais e com despedida; notas no fim", async () => {
    const tk = await token();
    let ev = await lines(await turnoPOST(turnoReq({ action: "responder", token: tk, instrucao: "Fale da salada." })));
    expect(replies(ev)).toEqual(["Ho, ho, ho!", "Os duendes me contaram uma coisa: Fale da salada."]);
    ev = await lines(await turnoPOST(turnoReq({ action: "responder", token: tk, instrucao: "Despeça-se agora com muito carinho." })));
    expect(replies(ev)).toEqual(["Ho, ho, ho!", "Foi muito bom falar com você, Lucas.", "Feliz Natal!"]);
    expect(ev.at(-2)).toEqual({ t: "tool", name: "encerrar_ligacao" });
    ev = await lines(await turnoPOST(turnoReq({ action: "texto", token: tk, texto: "legal", notas: ["Elogie o desenho"] })));
    expect(replies(ev).at(-1)).toBe("Lembrei: Elogie o desenho.");
  });

  it("perto do tempo máximo, o personagem se despede", async () => {
    const tk = signCallToken({ iat: Date.now() - 9.5 * 60_000, maxMs: 10 * 60_000 }, authSecret());
    const ev = await lines(await turnoPOST(turnoReq({ action: "texto", token: tk, texto: "oi" })));
    expect(ev.some((e) => e.t === "tool" && e.name === "encerrar_ligacao")).toBe(true);
  });

  it("x-mock: asr-erro, llm-erro, tts-erro (fallback) e lento", async () => {
    const tk = await token();
    let ev = await lines(await turnoPOST(turnoReq({ action: "turno", token: tk }, fala(0.1), { "x-mock": "asr-erro" })));
    expect(ev).toEqual([{ t: "error", stage: "asr", message: "Não consegui ouvir direito." }]);
    ev = await lines(await turnoPOST(turnoReq({ action: "turno", token: tk }, fala(0.1), { "x-mock": "llm-erro" })));
    expect(ev).toEqual([
      { t: "heard", text: FALAS_CRIANCA[0] },
      { t: "error", stage: "llm", message: "O Papai Noel não conseguiu responder agora." },
    ]);
    ev = await lines(await turnoPOST(turnoReq({ action: "abertura", token: tk }, undefined, { "x-mock": "tts-erro" })));
    expect(tipos(ev)).toEqual(["tts-fallback", "reply", "reply", "reply", "reply", "end"]);
    const t0 = Date.now();
    await lines(await turnoPOST(turnoReq({ action: "abertura", token: tk }, undefined, { "x-mock": "lento" })));
    expect(Date.now() - t0).toBeGreaterThanOrEqual(1900);
  });

  it("x-mock é ignorado fora do simulado", async () => {
    const tk = await token();
    fake();
    const ev = await lines(await turnoPOST(turnoReq({ action: "abertura", token: tk }, undefined, { "x-mock": "llm-erro" })));
    expect(ev.at(-1)).toEqual({ t: "end" });
  });
});

describe("/api/turno com provedor falso", () => {
  it("ordem: heard → (reply → audio*)+ → end; modelo recebe sistema + histórico", async () => {
    const tk = await token();
    const p = fake();
    const ev = await lines(await turnoPOST(turnoReq({ action: "turno", token: tk, messages: [{ role: "assistant", content: "Oi!" }] }, fala(0.1))));
    expect(tipos(ev)).toEqual(["heard", "reply", "audio", "audio", "reply", "audio", "audio", "end"]);
    expect(replies(ev)).toEqual(["Olá!", "Tudo bem?"]);
    const msgs = p.calls.reply[0][0] as { role: string; content: string }[];
    expect(msgs[0].role).toBe("system");
    expect(msgs.at(-1)).toEqual({ role: "user", content: 'Lucas disse: "oi"' });
    expect(p.calls.synthesize.map((c) => [c[0], c[1]])).toEqual([
      ["Olá!", "PT-BR.Diego"],
      ["Tudo bem?", "PT-BR.Diego"],
    ]);
  });

  it("heard vazio não chama o modelo nem a voz", async () => {
    const tk = await token();
    const p = fake({ transcribe: async () => "   " });
    expect(await lines(await turnoPOST(turnoReq({ action: "turno", token: tk }, fala(0.1))))).toEqual([{ t: "heard", text: "" }, { t: "end" }]);
    expect(p.calls.reply).toHaveLength(0);
    expect(p.calls.synthesize).toHaveLength(0);
  });

  it("a voz da frase 1 é sintetizada enquanto o modelo escreve a frase 2", async () => {
    const tk = await token();
    const ordem: string[] = [];
    let liberar!: () => void;
    const portao = new Promise<void>((r) => (liberar = r));
    fake({
      reply: async function* () {
        yield "Primeira frase. ";
        await new Promise((r) => setTimeout(r, 20));
        ordem.push("modelo ainda escrevendo");
        await portao;
        yield "Segunda frase.";
      },
      synthesize: async function* (text) {
        ordem.push(`voz: ${text}`);
        if (text === "Primeira frase.") setTimeout(liberar, 30);
        yield Buffer.alloc(2);
      },
    });
    const ev = await lines(await turnoPOST(turnoReq({ action: "abertura", token: tk })));
    expect(ordem[0]).toBe("voz: Primeira frase.");
    expect(ordem).toEqual(["voz: Primeira frase.", "modelo ainda escrevendo", "voz: Segunda frase."]);
    expect(replies(ev)).toEqual(["Primeira frase.", "Segunda frase."]);
  });

  it("voz pedida falha: tenta SANTA_VOICE uma vez e segue com ela", async () => {
    const tk = await token();
    process.env.SANTA_VOICE = "PT-BR.Diego";
    const p = fake({
      synthesize: async function* (_t, voz) {
        if (voz === "PT-BR.Louise") throw new AIError("IA_INDISPONIVEL");
        yield Buffer.alloc(2);
      },
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const ev = await lines(await turnoPOST(turnoReq({ action: "abertura", token: tk, voz: "PT-BR.Louise" })));
    expect(tipos(ev)).toEqual(["reply", "audio", "reply", "audio", "end"]);
    expect(p.calls.synthesize.map((c) => c[1])).toEqual(["PT-BR.Louise", "PT-BR.Diego", "PT-BR.Diego"]);
  });

  it("voz falha de vez: tts-fallback uma vez, depois só reply", async () => {
    const tk = await token();
    const p = fake({
      synthesize: async function* () {
        throw new AIError("IA_INDISPONIVEL");
      },
    });
    const ev = await lines(await turnoPOST(turnoReq({ action: "abertura", token: tk })));
    expect(tipos(ev)).toEqual(["tts-fallback", "reply", "reply", "end"]);
    expect(p.calls.synthesize).toHaveLength(2); // pedida + reserva; depois do fallback não tenta mais
  });

  it("ferramentas saem depois das frases, e marcas nunca viram fala", async () => {
    const tk = await token();
    const p = fake({
      reply: async function* () {
        yield "Que pedido lindo! [[anotar_";
        yield "pedido: bicicleta azul]] Tchau, Lucas! [[encerrar_ligacao]]";
      },
    });
    const ev = await lines(await turnoPOST(turnoReq({ action: "texto", token: tk, texto: "quero uma bicicleta" })));
    expect(tipos(ev)).toEqual(["heard", "reply", "audio", "audio", "reply", "audio", "audio", "tool", "tool", "end"]);
    expect(ev.slice(-3)).toEqual([
      { t: "tool", name: "anotar_pedido", descricao: "bicicleta azul" },
      { t: "tool", name: "encerrar_ligacao" },
      { t: "end" },
    ]);
    expect(p.calls.synthesize.map((c) => c[0])).toEqual(["Que pedido lindo!", "Tchau, Lucas!"]);
  });

  it("falha do modelo no meio: o que já veio é falado e depois vem o erro com o nome do personagem", async () => {
    const tk = await token();
    fake({
      reply: async function* () {
        yield "Oi, Lucas! ";
        throw new AIError("IA_INDISPONIVEL");
      },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const foto: ConversaCfg = { ...cfg, personagem: { tipo: "foto", nome: "Vovó Lúcia", descricao: "avó" } };
    const ev = await lines(await turnoPOST(turnoReq({ action: "abertura", token: tk, cfg: foto })));
    expect(tipos(ev)).toEqual(["reply", "audio", "audio", "error"]);
    expect(ev.at(-1)).toEqual({ t: "error", stage: "llm", message: "Vovó Lúcia não conseguiu responder agora." });
  });

  it("sem chave: mensagem de configuração", async () => {
    const tk = await token();
    fake({
      transcribe: async () => {
        throw new AIError("IA_SEM_CHAVE");
      },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await lines(await turnoPOST(turnoReq({ action: "turno", token: tk }, fala(0.1))))).toEqual([
      { t: "error", stage: "asr", message: "A IA ainda não foi configurada (falta NVIDIA_API_KEY)." },
    ]);
  });

  it("WAV que não é de 16 kHz: error asr", async () => {
    const tk = await token();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const ev = await lines(await turnoPOST(turnoReq({ action: "turno", token: tk }, encodeWav(new Float32Array(100), 44100))));
    expect(ev).toEqual([{ t: "error", stage: "asr", message: "Não consegui ouvir direito." }]);
  });

  it("cancelar no meio interrompe o modelo e a voz, sem registrar erro", async () => {
    const tk = await token();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    let sinal: AbortSignal | undefined;
    let depois = false;
    const p = fake({
      reply: async function* (_m, signal) {
        sinal = signal;
        yield "Primeira frase. ";
        await new Promise((r) => setTimeout(r, 50));
        depois = true;
        yield "Segunda.";
      },
    });
    const res = await turnoPOST(turnoReq({ action: "abertura", token: tk }));
    const reader = res.body!.getReader();
    await reader.read();
    await reader.cancel();
    expect(sinal?.aborted).toBe(true);
    await new Promise((r) => setTimeout(r, 80));
    expect(depois).toBe(true); // o falso não olha o sinal; mesmo assim a 2ª frase não vira voz
    expect(p.calls.synthesize.map((c) => c[0])).toEqual(["Primeira frase."]);
    expect((p.calls.synthesize[0][2] as AbortSignal).aborted).toBe(true);
    expect(err).not.toHaveBeenCalled();
  });

  it("logs nunca levam o texto da conversa", async () => {
    const tk = await token();
    const spies = [vi.spyOn(console, "info"), vi.spyOn(console, "warn"), vi.spyOn(console, "error"), vi.spyOn(console, "log")].map((s) =>
      s.mockImplementation(() => {}),
    );
    fake({
      transcribe: async () => "meu segredo de criança",
      reply: async function* () {
        yield "Resposta secreta do personagem.";
        throw new Error("Resposta secreta do personagem");
      },
    });
    await lines(await turnoPOST(turnoReq({ action: "turno", token: tk }, fala(0.1))));
    const tudo = JSON.stringify(spies.flatMap((s) => s.mock.calls));
    expect(tudo).not.toContain("segredo");
    expect(tudo).not.toContain("secreta");
  });
});

describe("/api/turno: validação, credencial e limites", () => {
  it("credencial inválida, expirada e fora do tempo: 401", async () => {
    let res = await turnoPOST(turnoReq({ action: "abertura", token: "lixo" }));
    expect(res.status).toBe(401);
    const velha = signCallToken({ iat: Date.now() - 60 * 60_000, maxMs: 10 * 60_000 }, authSecret());
    res = await turnoPOST(turnoReq({ action: "abertura", token: velha }));
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("A ligação expirou. Comece uma nova ligação.");
    const passou = signCallToken({ iat: Date.now() - 13 * 60_000, maxMs: 10 * 60_000 }, authSecret());
    res = await turnoPOST(turnoReq({ action: "abertura", token: passou }));
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("A ligação chegou ao tempo máximo.");
  });

  it("voz inválida, meta quebrada, turno sem áudio, texto vazio: 400; áudio grande: 413", async () => {
    const tk = await token();
    expect((await turnoPOST(turnoReq({ action: "abertura", token: tk, voz: "Magpie-Multilingual.PT-BR.Diego" }))).status).toBe(400);
    expect((await turnoPOST(turnoReq({ action: "abertura", token: tk, voz: "Jason" }))).status).toBe(400);
    expect((await turnoPOST(turnoReq({ action: "turno", token: tk }))).status).toBe(400);
    expect((await turnoPOST(turnoReq({ action: "texto", token: tk, texto: " " }))).status).toBe(400);
    expect((await turnoPOST(turnoReq({ action: "responder", token: tk }))).status).toBe(400);
    expect((await turnoPOST(turnoReq({ action: "abertura", token: tk, notas: Array(11).fill("x") }))).status).toBe(400);
    const muitas = Array.from({ length: 81 }, () => ({ role: "user" as const, content: "x" }));
    expect((await turnoPOST(turnoReq({ action: "abertura", token: tk, messages: muitas }))).status).toBe(400);
    const fd = new FormData();
    fd.set("meta", "{quebrado");
    const res = await turnoPOST(new Request("http://x/api/turno", { method: "POST", body: fd, headers: headers() }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Pedido inválido." });
    const grande = await turnoPOST(turnoReq({ action: "turno", token: tk }, new Blob([new Uint8Array(2 * 1024 * 1024 + 1)])));
    expect(grande.status).toBe(413);
  });

  it("limite de 400 turnos por credencial", async () => {
    const tk = await token();
    fake({ synthesize: async function* () {}, reply: async function* () { yield "Oi."; } });
    for (let i = 0; i < 400; i++) {
      const res = await turnoPOST(turnoReq({ action: "abertura", token: tk }));
      expect(res.status).toBe(200);
      await res.text();
    }
    const res = await turnoPOST(turnoReq({ action: "abertura", token: tk }));
    expect(res.status).toBe(429);
    // outra ligação do mesmo IP ainda pode
    expect((await turnoPOST(turnoReq({ action: "abertura", token: await token() }))).status).toBe(200);
  });
});

describe("/api/vozes e /api/voz-teste", () => {
  it("vozes: lista do provedor e padrão; código errado 401", async () => {
    const res = await vozesPOST(jsonReq("/api/vozes", { codigo: "teste123" }));
    expect(res.status).toBe(200);
    const b = await res.json();
    expect(b.vozes).toContain("PT-BR.Diego");
    expect(b.padrao).toBe("PT-BR.Diego");
    expect((await vozesPOST(jsonReq("/api/vozes", { codigo: "x" }))).status).toBe(401);
  });

  it("vozes: se o provedor falhar, usa a reserva", async () => {
    fake({
      listVoices: async () => {
        throw new AIError("IA_INDISPONIVEL");
      },
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const b = await (await vozesPOST(jsonReq("/api/vozes", { codigo: "teste123" }))).json();
    expect(b.vozes[0]).toBe("PT-BR.Diego");
    expect(b.vozes.length).toBeGreaterThan(3);
  });

  it("voz-teste: frase FIXA (ignora texto do navegador), audio… e end", async () => {
    const p = fake();
    const ev = await lines(await vozTestePOST(jsonReq("/api/voz-teste", { codigo: "teste123", voz: "PT-BR.Louise", texto: "INJETADO", text: "INJETADO" })));
    expect(tipos(ev)).toEqual(["audio", "audio", "end"]);
    expect(p.calls.synthesize[0].slice(0, 2)).toEqual(["Ho, ho, ho! Olá, aqui é o Papai Noel, falando lá do Polo Norte!", "PT-BR.Louise"]);
    await lines(await vozTestePOST(jsonReq("/api/voz-teste", { codigo: "teste123", voz: "PT-BR.Diego", personagem: "foto" })));
    expect(p.calls.synthesize[1][0]).toBe("Oi! Esta é a minha voz. Gostou?");
  });

  it("voz-teste: voz inválida 400, código errado 401, falha da voz vira error tts", async () => {
    expect((await vozTestePOST(jsonReq("/api/voz-teste", { codigo: "teste123", voz: "../etc" }))).status).toBe(400);
    expect((await vozTestePOST(jsonReq("/api/voz-teste", { codigo: "errado", voz: "PT-BR.Diego" }))).status).toBe(401);
    fake({
      synthesize: async function* () {
        throw new AIError("IA_INDISPONIVEL");
      },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await lines(await vozTestePOST(jsonReq("/api/voz-teste", { codigo: "teste123", voz: "PT-BR.Diego" })))).toEqual([
      { t: "error", stage: "tts", message: "A voz do servidor não respondeu agora." },
    ]);
  });

  it("limite de 60 por hora por IP (vozes + voz-teste)", async () => {
    fake();
    for (let i = 0; i < 60; i++) expect((await vozesPOST(jsonReq("/api/vozes", { codigo: "teste123" }))).status).toBe(200);
    expect((await vozTestePOST(jsonReq("/api/voz-teste", { codigo: "teste123", voz: "PT-BR.Diego" }))).status).toBe(429);
  });
});

describe("/api/resumo", () => {
  it("simulado: resumo com os pedidos", async () => {
    const tk = await token();
    const res = await resumoPOST(jsonReq("/api/resumo", { token: tk, cfg, messages: [{ role: "user", content: "oi" }], pedidos: ["dinossauro verde"] }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ resumo: "Resumo simulado: dinossauro verde." });
    const vazio = await (await resumoPOST(jsonReq("/api/resumo", { token: tk, cfg, messages: [], pedidos: [] }))).json();
    expect(vazio.resumo).toBe("Resumo simulado: sem pedidos.");
  });

  it("credencial inválida 401; falha do modelo 502; limite 429", async () => {
    expect((await resumoPOST(jsonReq("/api/resumo", { token: "x", cfg, messages: [], pedidos: [] }))).status).toBe(401);
    const tk = await token();
    fake({
      complete: async () => {
        throw new AIError("IA_INDISPONIVEL");
      },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await resumoPOST(jsonReq("/api/resumo", { token: tk, cfg, messages: [], pedidos: [] }));
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe("Não consegui preparar o resumo agora.");
    for (let i = 0; i < 19; i++) await resumoPOST(jsonReq("/api/resumo", { token: tk, cfg, messages: [], pedidos: [] }));
    expect((await resumoPOST(jsonReq("/api/resumo", { token: tk, cfg, messages: [], pedidos: [] }))).status).toBe(429);
  });
});
