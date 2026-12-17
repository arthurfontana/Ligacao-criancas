import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/retrato/route";
import { tempos } from "@/lib/server/http";
import { deps } from "@/lib/server/openai";
import { _resetLimits } from "@/lib/server/ratelimit";

const NOMES = ["APP_ACCESS_CODE", "APP_PASSWORD", "GPT_API_KEY", "OPENAI_API_KEY", "OPENAI_IMAGE_MODEL", "LIVE_MOCK", "VERCEL_ENV"];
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
  ip = `10.1.0.${++ipN}`;
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  for (const k of NOMES) if (salvo[k] === undefined) delete process.env[k];
  else process.env[k] = salvo[k];
  deps.fetch = fetchOriginal;
  vi.restoreAllMocks();
});

const req = (body: unknown) =>
  new Request("http://x/api/retrato", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", "x-forwarded-for": ip } });
const FOTO = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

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
const imagemOk = (b64 = "QUJD") => new Response(JSON.stringify({ data: [{ b64_json: b64 }] }), { status: 200 });
const erro = (status: number, code = "x", message = "m", param = "") => new Response(JSON.stringify({ error: { code, message, param } }), { status });

describe("/api/retrato", () => {
  it("simulado: devolve um SVG sem chamar a OpenAI", async () => {
    const r = await POST(req({ codigo: "teste123", modo: "papai-noel" }));
    expect(r.status).toBe(200);
    const b = await r.json();
    expect(b).toMatchObject({ simulado: true, modelo: "simulador" });
    expect(b.imagem).toMatch(/^data:image\/svg\+xml;base64,/);
  });

  it("código errado: 401; pedido inválido (foto sem imagem): 400", async () => {
    expect((await POST(req({ codigo: "errado", modo: "papai-noel" }))).status).toBe(401);
    expect((await POST(req({ codigo: "teste123", modo: "foto" }))).status).toBe(400);
    expect((await POST(req({ codigo: "teste123", modo: "descricao" }))).status).toBe(400);
  });

  it("generations: manda o JSON esperado e devolve a data URL", async () => {
    const pedidos = openaiFalsa(imagemOk());
    const r = await POST(req({ codigo: "teste123", modo: "descricao", nome: "Elsa", descricao: 'rainha "do gelo"' }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ imagem: "data:image/jpeg;base64,QUJD", simulado: false, modelo: "gpt-image-2" });
    expect(pedidos[0].url).toBe("https://api.openai.com/v1/images/generations");
    const j = JSON.parse(String(pedidos[0].init.body));
    expect(j).toMatchObject({ model: "gpt-image-2", size: "1024x1536", quality: "medium", output_format: "jpeg", output_compression: 90, n: 1 });
    expect(j.prompt).toContain("Elsa");
    expect(j.prompt).not.toContain('"do gelo"');
  });

  it("edits: multipart com image[]", async () => {
    const pedidos = openaiFalsa(imagemOk());
    const r = await POST(req({ codigo: "teste123", modo: "foto", imagem: FOTO }));
    expect(r.status).toBe(200);
    expect(pedidos[0].url).toBe("https://api.openai.com/v1/images/edits");
    const fd = pedidos[0].init.body as FormData;
    expect(fd.get("model")).toBe("gpt-image-2");
    expect(fd.get("image[]")).toBeInstanceOf(File);
    expect(fd.get("output_format")).toBe("jpeg");
  });

  it("modelo inexistente: tenta de novo com gpt-image-1", async () => {
    const pedidos = openaiFalsa(erro(404, "model_not_found", "The model `gpt-image-2` does not exist"), imagemOk());
    const r = await POST(req({ codigo: "teste123", modo: "papai-noel" }));
    expect(r.status).toBe(200);
    expect((await r.json()).modelo).toBe("gpt-image-1");
    expect(JSON.parse(String(pedidos[1].init.body)).model).toBe("gpt-image-1");
  });

  it("400 por parâmetro: tenta só com model, prompt e size", async () => {
    const pedidos = openaiFalsa(erro(400, "unknown_parameter", "Unknown parameter", "output_compression"), imagemOk());
    expect((await POST(req({ codigo: "teste123", modo: "papai-noel" }))).status).toBe(200);
    expect(Object.keys(JSON.parse(String(pedidos[1].init.body))).sort()).toEqual(["model", "prompt", "size"]);
  });

  it("recusa de segurança: 422 amigável; outro erro: 502 genérico", async () => {
    openaiFalsa(erro(400, "moderation_blocked", "rejected by the safety system"));
    const r = await POST(req({ codigo: "teste123", modo: "papai-noel" }));
    expect(r.status).toBe(422);
    expect((await r.json()).error).toBe("A OpenAI não aceitou criar essa imagem. Tente outra foto ou outra descrição.");
    openaiFalsa(new Response("boom", { status: 500 }));
    expect((await POST(req({ codigo: "teste123", modo: "papai-noel" }))).status).toBe(502);
  });

  it("limite: o 11º retrato na hora dá 429", async () => {
    for (let i = 0; i < 10; i++) expect((await POST(req({ codigo: "teste123", modo: "papai-noel" }))).status).toBe(200);
    expect((await POST(req({ codigo: "teste123", modo: "papai-noel" }))).status).toBe(429);
  });
});
