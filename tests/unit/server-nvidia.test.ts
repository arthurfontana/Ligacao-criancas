import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AIError, complete, readSse, streamReply, stripThink } from "@/lib/server/nvidia";
import { loadRivaServices, parseVoices, rivaMetadata, synthesize, transcribe, voiceName, type SynthesisConfig } from "@/lib/server/riva";

const enc = new TextEncoder();
/** Corpo SSE entregue nos pedaços exatos dados (para testar linhas partidas). */
const sseBody = (pieces: string[]) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      for (const p of pieces) c.enqueue(enc.encode(p));
      c.close();
    },
  });
const delta = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
const collect = async (it: AsyncIterable<string>) => {
  const out: string[] = [];
  for await (const p of it) out.push(p);
  return out;
};
async function* from(parts: string[]) {
  for (const p of parts) yield p;
}

describe("SSE", () => {
  it("junta linhas partidas no meio do JSON e para no [DONE]", async () => {
    const full = delta("Ho, ho") + delta(", ho!") + ": keep-alive\n\n" + "data: [DONE]\n\n" + delta("depois");
    const pieces = full.match(/[\s\S]{1,7}/g)!;
    const datas = await collect(readSse(sseBody(pieces)));
    expect(datas.map((d) => JSON.parse(d).choices[0].delta.content)).toEqual(["Ho, ho", ", ho!"]);
  });

  it("aceita \\r\\n e última linha sem quebra", async () => {
    const datas = await collect(readSse(sseBody(['data: {"a":1}\r\n\r\n', 'data: {"a":2}'])));
    expect(datas).toEqual(['{"a":1}', '{"a":2}']);
  });

  it("stripThink tira raciocínio mesmo com a tag partida", async () => {
    expect((await collect(stripThink(from(["Oi <thi", "nk>segredo</th", "ink>tudo", " bem?"])))).join("")).toBe("Oi tudo bem?");
    expect((await collect(stripThink(from(["a < b", " e <x>"])))).join("")).toBe("a < b e <x>");
    expect((await collect(stripThink(from(["<think>só pensando"])))).join("")).toBe("");
  });
});

describe("streamReply e complete", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    process.env.NVIDIA_API_KEY = "teste";
    delete process.env.SANTA_MODEL;
    delete process.env.NVIDIA_LIVE_MODEL;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
    delete process.env.NVIDIA_API_KEY;
    delete process.env.SANTA_MODEL;
  });

  it("pede em fluxo, sem raciocínio, e devolve os pedaços", async () => {
    fetchMock.mockResolvedValueOnce(new Response(sseBody([delta("Olá"), delta(", Lucas!"), "data: [DONE]\n\n"]), { status: 200 }));
    expect((await collect(streamReply([{ role: "user", content: "x" }], { maxTokens: 220 }))).join("")).toBe("Olá, Lucas!");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://integrate.api.nvidia.com/v1/chat/completions");
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ model: "nvidia/nemotron-3.5-lightning-30b-a3b", stream: true, max_tokens: 220, temperature: 0.7 });
    expect(body.chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(init.headers.authorization).toBe("Bearer teste");
  });

  it("modelo aposentado (404/410) pula para o próximo da lista", async () => {
    process.env.SANTA_MODEL = "velho/m, novo/m";
    fetchMock
      .mockResolvedValueOnce(new Response("gone", { status: 410 }))
      .mockResolvedValueOnce(new Response(sseBody([delta("Oi!")]), { status: 200 }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await collect(streamReply([{ role: "user", content: "x" }]))).join("")).toBe("Oi!");
    expect(fetchMock.mock.calls.map((c) => JSON.parse(c[1].body).model)).toEqual(["velho/m", "novo/m"]);
    warn.mockRestore();
  });

  it("fluxo falhou antes do 1º pedaço: tenta uma vez sem fluxo", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("erro", { status: 500 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: "<think>x</think>Ho, ho!" } }] }), { status: 200 }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await collect(streamReply([{ role: "user", content: "x" }]))).toEqual(["Ho, ho!"]);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).stream).toBe(false);
    warn.mockRestore();
  });

  it("sem chave: IA_SEM_CHAVE sem chamar a API", async () => {
    delete process.env.NVIDIA_API_KEY;
    await expect(collect(streamReply([{ role: "user", content: "x" }]))).rejects.toMatchObject({ code: "IA_SEM_CHAVE" });
    await expect(complete([{ role: "user", content: "x" }])).rejects.toBeInstanceOf(AIError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("cancelado pelo cliente: não tenta de novo", async () => {
    const ac = new AbortController();
    fetchMock.mockImplementation(async () => {
      ac.abort();
      throw Object.assign(new Error("abortado"), { name: "AbortError" });
    });
    await expect(collect(streamReply([{ role: "user", content: "x" }], { signal: ac.signal }))).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("erro HTTP no complete vira IA_INDISPONIVEL com o status (sem o corpo)", async () => {
    fetchMock.mockResolvedValue(new Response("texto da conversa ecoado", { status: 429 }));
    const e = await complete([{ role: "user", content: "x" }]).catch((x) => x);
    expect(e).toMatchObject({ code: "IA_INDISPONIVEL", status: 429 });
    expect(String(e.message)).not.toContain("ecoado");
  });
});

describe("riva", () => {
  it("metadados levam function-id e Bearer; sem chave, IA_SEM_CHAVE", async () => {
    process.env.NVIDIA_API_KEY = "k";
    const md = rivaMetadata("abc");
    expect(md.get("function-id")).toEqual(["abc"]);
    expect(md.get("authorization")).toEqual(["Bearer k"]);
    delete process.env.NVIDIA_API_KEY;
    await expect(transcribe(Buffer.alloc(3200))).rejects.toMatchObject({ code: "IA_SEM_CHAVE" });
    const it = synthesize("Oi", "PT-BR.Diego")[Symbol.asyncIterator]();
    await expect(it.next()).rejects.toMatchObject({ code: "IA_SEM_CHAVE" });
  });

  it("voz inválida é recusada antes de chamar o provedor", async () => {
    const it = synthesize("Oi", "Magpie-Multilingual.PT-BR.Diego")[Symbol.asyncIterator]();
    await expect(it.next()).rejects.toBeInstanceOf(AIError);
  });

  it("os .proto carregam (asr e tts existem)", () => {
    const { asr, tts } = loadRivaServices();
    expect(asr.service).toHaveProperty("StreamingRecognize");
    expect(tts.service).toHaveProperty("SynthesizeOnline");
    expect(tts.service).toHaveProperty("GetRivaSynthesisConfig");
  });

  it("voice_name do Magpie multilíngue", () => {
    expect(voiceName("PT-BR.Diego")).toBe("Magpie-Multilingual.PT-BR.Diego");
  });

  it("lista todas as vozes LOCALE.Nome (com emoção), PT-BR primeiro", () => {
    const res: SynthesisConfig = {
      model_config: [
        {
          parameters: {
            voice_name: "Magpie-Multilingual.EN-US.Jason",
            subvoices: "EN-US.Jason:0,EN-US.Jason.Calm:1,PT-BR.Louise:2,PT-BR.Diego:3,ES-US.Diego:4",
            language_code: "en-US",
          },
        },
        { parameters: { voice_name: "Magpie-Multilingual.PT-BR.Isabela" } },
      ],
    };
    expect(parseVoices(res)).toEqual(["PT-BR.Diego", "PT-BR.Isabela", "PT-BR.Louise", "EN-US.Jason", "EN-US.Jason.Calm", "ES-US.Diego"]);
    expect(parseVoices({})).toEqual([]);
  });
});
