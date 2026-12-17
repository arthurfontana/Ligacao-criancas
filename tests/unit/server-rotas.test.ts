import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversaCfg, VozCfg } from "@/lib/types";
import { POST as sessaoPOST } from "@/app/api/sessao/route";
import { POST as codigoPOST } from "@/app/api/codigo/route";
import { POST as vozTestePOST } from "@/app/api/voz-teste/route";
import { POST as resumoPOST } from "@/app/api/resumo/route";
import { signCallToken } from "@/lib/server/auth";
import { tempos } from "@/lib/server/http";
import { deps } from "@/lib/server/openai";
import { _resetLimits } from "@/lib/server/ratelimit";

// Nenhum teste aqui fala com a OpenAI de verdade: o fetch do servidor é trocado por um falso.

const NOMES = ["APP_ACCESS_CODE", "APP_PASSWORD", "AUTH_SECRET", "GPT_API_KEY", "OPENAI_API_KEY", "CALL_MAX_MINUTES", "SANTA_MODEL", "SANTA_REASONING", "LIVE_MOCK", "VERCEL_ENV"];
let salvo: Record<string, string | undefined>;
let ipN = 0;
let ip = "";
const fetchOriginal = deps.fetch;

beforeEach(() => {
  salvo = Object.fromEntries(NOMES.map((k) => [k, process.env[k]]));
  for (const k of NOMES) delete process.env[k];
  process.env.APP_ACCESS_CODE = "teste123";
  process.env.LIVE_MOCK = "1";
  tempos.codigoErradoMs = 0;
  _resetLimits();
  ip = `10.0.0.${++ipN}`;
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  for (const k of NOMES) if (salvo[k] === undefined) delete process.env[k];
  else process.env[k] = salvo[k];
  deps.fetch = fetchOriginal;
  vi.restoreAllMocks();
});

const cfg: ConversaCfg = { crianca: { nome: "Lucas", idade: "5" }, missao: "", personagem: { tipo: "papai-noel" } };
const voz: VozCfg = { voz: "cedar", velocidade: 0.95, paciencia: "alta", interromper: true };
const SDP = "v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\n";
const headers = (extra: Record<string, string> = {}) => ({ "x-forwarded-for": `${ip}, 1.1.1.1`, ...extra });
const jsonReq = (url: string, body: unknown, extra?: Record<string, string>) =>
  new Request(`http://x${url}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers(extra) } });
const sessao = (over: Record<string, unknown> = {}, extra?: Record<string, string>) => sessaoPOST(jsonReq("/api/sessao", { codigo: "teste123", cfg, voz, sdp: SDP, ...over }, extra));

/** Modo "de verdade" com a OpenAI falsa: guarda o que o servidor mandou e responde em sequência. */
function openaiFalsa(...respostas: Response[]) {
  delete process.env.LIVE_MOCK;
  process.env.GPT_API_KEY = "k-teste";
  const pedidos: { url: string; init: RequestInit }[] = [];
  deps.fetch = (async (url: string, init: RequestInit) => {
    pedidos.push({ url, init });
    return respostas.shift() ?? new Response("{}", { status: 500 });
  }) as typeof deps.fetch;
  return pedidos;
}
const sdpOk = () => new Response("v=0\r\nresposta", { status: 201, headers: { location: "/v1/realtime/calls/rtc_123" } });
const erroJson = (status: number, param = "", code = "x") => new Response(JSON.stringify({ error: { code, param, message: "m" } }), { status });

describe("/api/codigo", () => {
  it("certo 200 (sem chamar a OpenAI); errado 401; 10 erros na hora: 429", async () => {
    const pedidos = openaiFalsa();
    const r = await codigoPOST(jsonReq("/api/codigo", { codigo: "teste123" }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, simulado: false, modelo: "gpt-realtime-2.1-mini" });
    expect(pedidos).toHaveLength(0);
    for (let i = 0; i < 10; i++) expect((await codigoPOST(jsonReq("/api/codigo", { codigo: "errado" }))).status).toBe(401);
    expect((await codigoPOST(jsonReq("/api/codigo", { codigo: "teste123" }))).status).toBe(429);
  });
});

describe("/api/sessao", () => {
  it("simulado: credencial, tempo máximo e sdp vazio", async () => {
    process.env.CALL_MAX_MINUTES = "0.3";
    const res = await sessao();
    expect(res.status).toBe(200);
    const b = await res.json();
    expect(b).toMatchObject({ simulado: true, sdp: "", maxMinutos: 0.3, modelo: "gpt-realtime-2.1-mini" });
    expect(typeof b.token).toBe("string");
    expect(b.expiraEm).toBeGreaterThan(Date.now() + 18_000);
    expect((await sessao({}, { "x-mock": "sessao-erro" })).status).toBe(502);
  });

  it("de verdade: manda sdp + sessão (multipart) com a chave e devolve a resposta SDP", async () => {
    const pedidos = openaiFalsa(sdpOk());
    const res = await sessao();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ sdp: "v=0\r\nresposta", simulado: false });
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].url).toBe("https://api.openai.com/v1/realtime/calls");
    expect((pedidos[0].init.headers as Record<string, string>).authorization).toBe("Bearer k-teste");
    const fd = pedidos[0].init.body as FormData;
    expect(fd.get("sdp")).toBe(SDP);
    const s = JSON.parse(String(fd.get("session")));
    expect(s).toMatchObject({ type: "realtime", model: "gpt-realtime-2.1-mini", audio: { output: { voice: "cedar" } } });
    expect(s.instructions).toContain("Lucas");
  });

  it("400 com raciocínio: tenta de novo sem ele; 429 vira aviso de créditos; 401 vira chave recusada", async () => {
    const pedidos = openaiFalsa(erroJson(400, "session.reasoning", "unknown_parameter"), sdpOk());
    expect((await sessao()).status).toBe(200);
    expect(JSON.parse(String((pedidos[1].init.body as FormData).get("session")))).not.toHaveProperty("reasoning");

    openaiFalsa(erroJson(429));
    let r = await sessao();
    expect(r.status).toBe(502);
    expect((await r.json()).error).toContain("créditos");
    openaiFalsa(erroJson(401));
    r = await sessao();
    expect((await r.json()).error).toContain("GPT_API_KEY");
  });

  it("reconexão com a credencial: mesmo tempo da ligação; inválida 401; sem código nem credencial 400", async () => {
    const pedidos = openaiFalsa(sdpOk(), sdpOk());
    const tk = (await (await sessao()).json()).token as string;
    const res = await sessaoPOST(jsonReq("/api/sessao", { token: tk, cfg, voz, sdp: SDP, historico: [{ role: "user", content: "quero uma bola" }] }));
    expect(res.status).toBe(200);
    expect(JSON.parse(String((pedidos[1].init.body as FormData).get("session"))).instructions).toContain("CRIANÇA: quero uma bola");
    expect((await sessaoPOST(jsonReq("/api/sessao", { token: "lixo", cfg, voz, sdp: SDP }))).status).toBe(401);
    expect((await sessaoPOST(jsonReq("/api/sessao", { cfg, voz, sdp: SDP }))).status).toBe(400);
  });

  it("código errado 401 (não conta como ligação); 20 ligações por hora por IP", async () => {
    expect((await sessao({ codigo: "errado" })).status).toBe(401);
    for (let i = 0; i < 20; i++) expect((await sessao()).status).toBe(200);
    const res = await sessao();
    expect(res.status).toBe(429);
    expect((await res.json()).error).toBe("Muitas ligações nesta hora. Tente mais tarde.");
  });

  it("configuração incompleta: 500 (sem código; ou sem chave fora do simulado; simulado ignorado em produção)", async () => {
    delete process.env.APP_ACCESS_CODE;
    let res = await sessao({ codigo: "x" });
    expect(res.status).toBe(500);
    expect((await res.json()).error).toContain("GPT_API_KEY");
    process.env.APP_PASSWORD = "senha-br";
    expect((await sessao({ codigo: "senha-br" })).status).toBe(200);
    delete process.env.LIVE_MOCK;
    expect((await sessao({ codigo: "senha-br" })).status).toBe(500);
    process.env.LIVE_MOCK = "1";
    process.env.VERCEL_ENV = "production";
    expect((await sessao({ codigo: "senha-br" })).status).toBe(500);
  });

  it("pedido inválido: JSON quebrado, campos grandes, voz desconhecida, sem SDP", async () => {
    expect((await sessaoPOST(new Request("http://x/api/sessao", { method: "POST", body: "{", headers: headers() }))).status).toBe(400);
    expect((await sessao({ cfg: { ...cfg, crianca: { nome: "x".repeat(41) } } })).status).toBe(400);
    expect((await sessao({ cfg: { ...cfg, missao: "x".repeat(1501) } })).status).toBe(400);
    expect((await sessao({ voz: { ...voz, voz: "PT-BR.Diego" } })).status).toBe(400);
    expect((await sessao({ sdp: "" })).status).toBe(400);
  });
});

describe("/api/voz-teste", () => {
  it("frase FIXA; sessão sem ouvir ninguém; voz inválida 400; código errado 401", async () => {
    const sim = await (await vozTestePOST(jsonReq("/api/voz-teste", { codigo: "teste123", voz: "cedar", velocidade: 1, personagem: "papai-noel", sdp: SDP }))).json();
    expect(sim).toMatchObject({ simulado: true });
    expect(sim.frase).toContain("Papai Noel");
    const pedidos = openaiFalsa(sdpOk());
    const r = await vozTestePOST(jsonReq("/api/voz-teste", { codigo: "teste123", voz: "marin", velocidade: 1, personagem: "foto", sdp: SDP }));
    expect(r.status).toBe(200);
    const s = JSON.parse(String((pedidos[0].init.body as FormData).get("session")));
    expect(s.audio.input.turn_detection).toBeNull();
    expect(s.audio.output.voice).toBe("marin");
    expect((await vozTestePOST(jsonReq("/api/voz-teste", { codigo: "teste123", voz: "Zeca", velocidade: 1, personagem: "foto", sdp: SDP }))).status).toBe(400);
    expect((await vozTestePOST(jsonReq("/api/voz-teste", { codigo: "x", voz: "cedar", velocidade: 1, personagem: "foto", sdp: SDP }))).status).toBe(401);
  });
});

describe("/api/resumo", () => {
  const tk = () => signCallToken({ iat: Date.now(), maxMs: 600_000 });

  it("simulado: resumo com os pedidos; x-mock resumo-erro: 502", async () => {
    const res = await resumoPOST(jsonReq("/api/resumo", { token: tk(), cfg, messages: [{ role: "user", content: "oi" }], pedidos: ["dinossauro verde"] }));
    expect(await res.json()).toEqual({ resumo: "Resumo simulado: dinossauro verde." });
    expect((await resumoPOST(jsonReq("/api/resumo", { token: tk(), cfg, messages: [], pedidos: [] }, { "x-mock": "resumo-erro" }))).status).toBe(502);
  });

  it("de verdade: Responses API com modelo de texto pequeno, sem guardar; credencial inválida 401", async () => {
    const pedidos = openaiFalsa(new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "**Lucas** pediu uma bola." }] }] })));
    const res = await resumoPOST(jsonReq("/api/resumo", { token: tk(), cfg, messages: [{ role: "user", content: "quero uma bola" }], pedidos: ["bola"] }));
    expect(await res.json()).toEqual({ resumo: "Lucas pediu uma bola." });
    expect(pedidos[0].url).toBe("https://api.openai.com/v1/responses");
    expect(JSON.parse(String(pedidos[0].init.body))).toMatchObject({ model: "gpt-5.4-mini", store: false });
    expect((await resumoPOST(jsonReq("/api/resumo", { token: "x", cfg, messages: [], pedidos: [] }))).status).toBe(401);
  });
});
