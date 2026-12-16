import { describe, expect, it } from "vitest";
import { ApiError, MSG_CAIU, postJson, postNdjson, readNdjson, stageForStatus } from "@/lib/call/ndjson";
import { httpTransport, limitarFalas } from "@/lib/call/transport";
import type { LiveEvent, TurnoMeta } from "@/lib/types";

function streamBody(chunks: string[], status = 200) {
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(c) {
        for (const ch of chunks) c.enqueue(enc.encode(ch));
        c.close();
      },
    }),
    { status, headers: { "content-type": "application/x-ndjson" } },
  );
}

async function collect(it: AsyncIterable<LiveEvent>) {
  const out: LiveEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

const DROP = { t: "error", stage: "rede", message: MSG_CAIU };

describe("readNdjson", () => {
  it("junta linhas partidas entre pedaços", async () => {
    const ev = await collect(readNdjson(streamBody(['{"t":"he', 'ard","text":"oi"}\n{"t":"rep', 'ly","text":"Ho"}\n{"t":"end"}\n'])));
    expect(ev).toEqual([{ t: "heard", text: "oi" }, { t: "reply", text: "Ho" }, { t: "end" }]);
  });

  it("aceita a última linha sem quebra no fim", async () => {
    expect(await collect(readNdjson(streamBody(['{"t":"reply","text":"a"}\n{"t":"end"}'])))).toEqual([
      { t: "reply", text: "a" },
      { t: "end" },
    ]);
  });

  it("fluxo cortado sem end vira erro de rede", async () => {
    expect(await collect(readNdjson(streamBody(['{"t":"reply","text":"yo"}\n'])))).toEqual([{ t: "reply", text: "yo" }, DROP]);
  });

  it("linha inválida vira erro de rede e para", async () => {
    expect(await collect(readNdjson(streamBody(["isto não é json\n", '{"t":"end"}\n'])))).toEqual([DROP]);
  });

  it("para depois de error", async () => {
    const ev = await collect(readNdjson(streamBody(['{"t":"error","stage":"llm","message":"x"}\n{"t":"end"}\n'])));
    expect(ev).toEqual([{ t: "error", stage: "llm", message: "x" }]);
  });

  it("abort do chamador encerra em silêncio", async () => {
    const ac = new AbortController();
    const fetchImpl = async (_u: string, init?: RequestInit) => {
      const enc = new TextEncoder();
      return new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(enc.encode('{"t":"heard","text":"a"}\n'));
            init!.signal!.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError")));
          },
        }),
      );
    };
    const out: LiveEvent[] = [];
    for await (const e of postNdjson(fetchImpl, "/api/turno", new FormData(), ac.signal)) {
      out.push(e);
      ac.abort();
    }
    expect(out).toEqual([{ t: "heard", text: "a" }]);
  });
});

describe("postNdjson / postJson", () => {
  it("HTTP 401 vira evento de erro auth com a mensagem do servidor", async () => {
    const f = async () => new Response(JSON.stringify({ error: "A ligação chegou ao tempo máximo." }), { status: 401 });
    expect(await collect(postNdjson(f, "/api/turno", new FormData()))).toEqual([
      { t: "error", stage: "auth", message: "A ligação chegou ao tempo máximo." },
    ]);
  });

  it("falha de rede vira evento de erro rede", async () => {
    const f = async () => {
      throw new TypeError("Failed to fetch");
    };
    const ev = await collect(postNdjson(f, "/api/turno", new FormData()));
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ t: "error", stage: "rede" });
  });

  it("stageForStatus", () => {
    expect(stageForStatus(0)).toBe("rede");
    expect(stageForStatus(401)).toBe("auth");
    expect(stageForStatus(429)).toBe("limite");
    expect(stageForStatus(500)).toBe("llm");
  });

  it("postJson rejeita com ApiError e o status", async () => {
    const f = async () => new Response(JSON.stringify({ error: "Código de acesso incorreto." }), { status: 401 });
    const err = await postJson<unknown>(f, "/api/sessao", {}).then(() => null as unknown as ApiError).catch((e: ApiError) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(401);
    expect(err.message).toBe("Código de acesso incorreto.");
    const rede = await postJson(async () => Promise.reject(new TypeError("x")), "/api/sessao", {}).then(() => null as unknown as ApiError).catch((e: ApiError) => e);
    expect(rede.status).toBe(0);
  });
});

describe("httpTransport", () => {
  const meta = (n: number): TurnoMeta => ({
    action: "turno",
    token: "tk",
    cfg: { crianca: { nome: "Leo" }, missao: "", personagem: { tipo: "papai-noel" } },
    voz: "PT-BR.Diego",
    messages: Array.from({ length: n }, (_, i) => ({ role: "user" as const, content: `m${i}` })),
    notas: Array.from({ length: 12 }, (_, i) => `n${i}`),
  });

  it("manda meta e o WAV no multipart, cortando falas em 80 e notas em 10", async () => {
    let url = "";
    let sent: FormData | undefined;
    const t = httpTransport({
      fetch: async (u, init) => {
        url = u;
        sent = init!.body as FormData;
        return streamBody(['{"t":"end"}\n']);
      },
    });
    await collect(t.turno(meta(100), new Uint8Array([1, 2, 3]), undefined));
    expect(url).toBe("/api/turno");
    const m = JSON.parse(sent!.get("meta") as string);
    expect(m.action).toBe("turno");
    expect(m.messages).toHaveLength(80);
    expect(m.messages[0].content).toBe("m20");
    expect(m.notas).toHaveLength(10);
    const audio = sent!.get("audio") as Blob;
    expect(audio.type).toBe("audio/wav");
    expect(audio.size).toBe(3);
  });

  it("sem WAV não manda o campo audio", async () => {
    let sent: FormData | undefined;
    const t = httpTransport({
      fetch: async (_u, init) => {
        sent = init!.body as FormData;
        return streamBody(['{"t":"end"}\n']);
      },
    });
    await collect(t.turno({ ...meta(1), action: "abertura" }, null));
    expect(sent!.get("audio")).toBeNull();
  });

  it("fechar() aborta os pedidos em andamento", async () => {
    let sig: AbortSignal | undefined;
    const t = httpTransport({
      fetch: (_u, init) =>
        new Promise((_res, rej) => {
          sig = init!.signal!;
          sig.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")));
        }),
    });
    const p = collect(t.turno(meta(1), null));
    await new Promise((r) => setTimeout(r, 0));
    t.fechar();
    expect(sig!.aborted).toBe(true);
    expect(await p).toEqual([]);
  });

  it("limitarFalas corta conteúdo longo e falas vazias", () => {
    const r = limitarFalas([
      { role: "user", content: "x".repeat(2000) },
      { role: "assistant", content: "  " },
    ]);
    expect(r).toHaveLength(1);
    expect(r[0].content).toHaveLength(1500);
  });
});
