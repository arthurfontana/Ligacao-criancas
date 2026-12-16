// Chamadas HTTP do navegador: JSON e NDJSON em fluxo (leitor copiado do streamApi do Business Result).
// Erros antes do fluxo viram ApiError (com o status HTTP); durante o fluxo, um evento `error`.
import type { Estagio, LiveEvent } from "@/lib/types";

/** status 0 = não chegou ao servidor (sem internet, DNS, conexão recusada). */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const MSG_REDE = "Sem internet ou o servidor não respondeu. Verifique a conexão e tente de novo.";
export const MSG_CAIU = "A conexão caiu. Tente de novo.";
const MSG_SEM_RESPOSTA = "O servidor não respondeu agora. Tente de novo em instantes.";

export const DROPPED: LiveEvent = { t: "error", stage: "rede", message: MSG_CAIU };

function offline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

const isAbort = (e: unknown, signal?: AbortSignal) =>
  !!signal?.aborted || (e as { name?: string } | null)?.name === "AbortError";

/** POST com tratamento uniforme de falha de rede. Abort intencional é repassado (quem chamou decide). */
async function post(fetchImpl: FetchLike, url: string, init: RequestInit): Promise<Response> {
  if (offline()) throw new ApiError(MSG_REDE, 0);
  try {
    return await fetchImpl(url, { ...init, method: "POST" });
  } catch (e) {
    if (isAbort(e, init.signal ?? undefined)) throw e;
    throw new ApiError(MSG_REDE, 0);
  }
}

async function errorFrom(res: Response): Promise<ApiError> {
  const data = (await res.json().catch(() => ({}))) as { error?: unknown };
  const msg = typeof data.error === "string" && data.error ? data.error : MSG_SEM_RESPOSTA;
  return new ApiError(msg, res.status);
}

/** POST JSON → JSON. Rejeita com ApiError (mensagem do servidor em português). */
export async function postJson<T>(fetchImpl: FetchLike, url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await post(fetchImpl, url, {
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw await errorFrom(res);
  try {
    return (await res.json()) as T;
  } catch {
    throw new ApiError(MSG_SEM_RESPOSTA, res.status);
  }
}

/** Estágio do evento de erro para uma resposta HTTP que não abriu o fluxo. */
export function stageForStatus(status: number): Estagio {
  if (status === 0) return "rede";
  if (status === 401 || status === 403) return "auth";
  if (status === 429) return "limite";
  return "llm";
}

/** Lê um corpo NDJSON. Linha inválida ou fluxo cortado sem `end`/`error` vira um evento de rede. */
export async function* readNdjson(res: Response, signal?: AbortSignal): AsyncGenerator<LiveEvent> {
  if (!res.body) {
    yield DROPPED;
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let finished = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        let ev: LiveEvent;
        try {
          ev = JSON.parse(line) as LiveEvent;
        } catch {
          finished = true;
          yield DROPPED;
          return;
        }
        if (!ev || typeof ev !== "object" || typeof (ev as { t?: unknown }).t !== "string") continue;
        if (ev.t === "end" || ev.t === "error") finished = true;
        yield ev;
        if (finished) return;
      }
    }
    // Última linha sem "\n" no fim.
    if (buf.trim() && !finished) {
      try {
        const ev = JSON.parse(buf) as LiveEvent;
        if (ev.t === "end" || ev.t === "error") finished = true;
        yield ev;
      } catch {
        /* cai no DROPPED abaixo */
      }
    }
  } catch (e) {
    if (isAbort(e, signal)) return;
  } finally {
    reader.cancel().catch(() => {});
  }
  if (signal?.aborted) return;
  if (!finished) yield DROPPED;
}

/**
 * POST (multipart ou JSON) que responde NDJSON. Nunca rejeita por falha de rede ou HTTP: devolve um
 * evento `error` (stage pelo status). Abort do chamador encerra em silêncio.
 */
export async function* postNdjson(
  fetchImpl: FetchLike,
  url: string,
  body: FormData | object,
  signal?: AbortSignal,
): AsyncGenerator<LiveEvent> {
  const init: RequestInit =
    body instanceof FormData
      ? { body, signal }
      : { body: JSON.stringify(body), headers: { "content-type": "application/json" }, signal };
  let res: Response;
  try {
    res = await post(fetchImpl, url, init);
  } catch (e) {
    if (isAbort(e, signal)) return;
    const status = e instanceof ApiError ? e.status : 0;
    yield { t: "error", stage: stageForStatus(status), message: e instanceof Error ? e.message : MSG_REDE };
    return;
  }
  if (!res.ok) {
    const err = await errorFrom(res);
    yield { t: "error", stage: stageForStatus(res.status), message: err.message };
    return;
  }
  yield* readNdjson(res, signal);
}
