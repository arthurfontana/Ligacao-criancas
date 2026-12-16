// Caminho entre o controlador e o servidor (HTTP). Injetável: os testes usam um transporte falso.
import type {
  Fala,
  LiveEvent,
  ResumoPedido,
  ResumoResposta,
  SessaoPedido,
  SessaoResposta,
  TurnoMeta,
  VozesResposta,
  VozTestePedido,
} from "@/lib/types";
import { postJson, postNdjson, type FetchLike } from "./ndjson";

export interface CallTransport {
  /** POST /api/sessao. Rejeita com ApiError (status 401, 429, 500, 0 = rede). */
  sessao(p: SessaoPedido, signal?: AbortSignal): Promise<SessaoResposta>;
  /** POST /api/turno (multipart: meta + audio). Nunca rejeita: falhas viram evento `error`. */
  turno(meta: TurnoMeta, wav: Uint8Array | null, signal?: AbortSignal): AsyncIterable<LiveEvent>;
  resumo(p: ResumoPedido, signal?: AbortSignal): Promise<ResumoResposta>;
  vozes(codigo: string, signal?: AbortSignal): Promise<VozesResposta>;
  vozTeste(p: VozTestePedido, signal?: AbortSignal): AsyncIterable<LiveEvent>;
  /** Aborta tudo o que estiver em andamento. */
  fechar(): void;
}

export const MAX_FALAS = 80;
export const MAX_CHARS = 1500;
export const MAX_NOTAS = 10;
export const MAX_NOTA_CHARS = 500;

/** Aplica os limites do servidor (80 falas de até 1500 caracteres) sem quebrar o pedido. */
export function limitarFalas(falas: Fala[]): Fala[] {
  return falas
    .filter((f) => f.content.trim())
    .slice(-MAX_FALAS)
    .map((f) => (f.content.length > MAX_CHARS ? { ...f, content: f.content.slice(0, MAX_CHARS) } : f));
}

export function limitarNotas(notas: string[]): string[] {
  return notas.slice(-MAX_NOTAS).map((n) => n.slice(0, MAX_NOTA_CHARS));
}

export function httpTransport(o: { fetch?: FetchLike; base?: string } = {}): CallTransport {
  const base = o.base ?? "";
  const doFetch: FetchLike = o.fetch ?? ((u, i) => fetch(u, i));
  const inflight = new Set<AbortController>();

  /** Liga o sinal do chamador a um AbortController próprio, para fechar() abortar tudo. */
  function track(signal?: AbortSignal) {
    const ac = new AbortController();
    inflight.add(ac);
    const onAbort = () => ac.abort();
    if (signal?.aborted) ac.abort();
    else signal?.addEventListener("abort", onAbort);
    const done = () => {
      signal?.removeEventListener("abort", onAbort);
      inflight.delete(ac);
    };
    return { signal: ac.signal, done };
  }

  async function json<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
    const t = track(signal);
    try {
      return await postJson<T>(doFetch, base + path, body, t.signal);
    } finally {
      t.done();
    }
  }

  async function* ndjson(path: string, body: FormData | object, signal?: AbortSignal): AsyncGenerator<LiveEvent> {
    const t = track(signal);
    try {
      yield* postNdjson(doFetch, base + path, body, t.signal);
    } finally {
      t.done();
    }
  }

  return {
    sessao: (p, signal) => json<SessaoResposta>("/api/sessao", p, signal),
    turno(meta, wav, signal) {
      const form = new FormData();
      const safe: TurnoMeta = {
        ...meta,
        messages: limitarFalas(meta.messages),
        ...(meta.notas ? { notas: limitarNotas(meta.notas) } : {}),
      };
      form.set("meta", JSON.stringify(safe));
      if (wav) form.set("audio", new Blob([wav as BlobPart], { type: "audio/wav" }), "fala.wav");
      return ndjson("/api/turno", form, signal);
    },
    resumo: (p, signal) => json<ResumoResposta>("/api/resumo", { ...p, messages: limitarFalas(p.messages) }, signal),
    vozes: (codigo, signal) => json<VozesResposta>("/api/vozes", { codigo }, signal),
    vozTeste: (p, signal) => ndjson("/api/voz-teste", p, signal),
    fechar() {
      for (const ac of inflight) ac.abort();
      inflight.clear();
    },
  };
}
