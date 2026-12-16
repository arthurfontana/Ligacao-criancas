import "server-only";
import { apiKey, baseUrl, liveModels } from "./env";
import type { Msg } from "./prompts";

/** Cliente da API de texto da NVIDIA (compatível com OpenAI), adaptado do Business Result. Só no servidor. */

export class AIError extends Error {
  constructor(
    public code: "IA_SEM_CHAVE" | "IA_INDISPONIVEL",
    message?: string,
    /** Status HTTP ou código gRPC, para o log (nunca o conteúdo). */
    public status?: number | string,
  ) {
    super(message ?? code);
  }
}

const TIMEOUT_MS = 20_000;

type Opts = { maxTokens?: number; temperature?: number; models?: string[]; timeoutMs?: number; signal?: AbortSignal };

const corpo = (model: string, messages: Msg[], o: Opts, stream: boolean) =>
  JSON.stringify({
    model,
    messages,
    temperature: o.temperature ?? 0.7,
    top_p: 0.9,
    max_tokens: o.maxTokens ?? 220,
    stream,
    chat_template_kwargs: { enable_thinking: false },
  });

const sinal = (o: Opts) => (o.signal ? AbortSignal.any([o.signal, AbortSignal.timeout(o.timeoutMs ?? TIMEOUT_MS)]) : AbortSignal.timeout(o.timeoutMs ?? TIMEOUT_MS));

/** Faz o POST tentando os modelos em ordem; 404/410 (modelo aposentado) passa para o próximo. */
async function post(messages: Msg[], o: Opts, stream: boolean): Promise<Response> {
  const key = apiKey();
  if (!key) throw new AIError("IA_SEM_CHAVE");
  let last: AIError | undefined;
  for (const model of o.models ?? liveModels()) {
    const res = await fetch(`${baseUrl()}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`,
        accept: stream ? "text/event-stream" : "application/json",
      },
      body: corpo(model, messages, o, stream),
      signal: sinal(o),
    });
    if (res.ok) return res;
    await res.body?.cancel().catch(() => {});
    last = new AIError("IA_INDISPONIVEL", `HTTP ${res.status} (${model})`, res.status);
    if (res.status === 404 || res.status === 410) {
      console.warn("[nvidia] modelo indisponível, tentando o próximo:", res.status, model);
      continue;
    }
    throw last;
  }
  throw last ?? new AIError("IA_INDISPONIVEL", "nenhum modelo configurado");
}

/** Resposta inteira, sem fluxo (resumo e reserva do fluxo). */
export async function complete(messages: Msg[], o: Opts = {}): Promise<string> {
  const res = await post(messages, o, false);
  const data = (await res.json().catch(() => null)) as { choices?: { message?: { content?: string | null } }[] } | null;
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new AIError("IA_INDISPONIVEL", "resposta sem conteúdo");
  return content.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

/** Lê um corpo SSE ("data: {...}" / "data: [DONE]") e devolve o conteúdo de cada "data:". Tolera linhas partidas. */
export async function* readSse(body: ReadableStream<Uint8Array>): AsyncIterable<string> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      buf += done ? dec.decode() : dec.decode(value, { stream: true });
      const lines = buf.split(/\r?\n/);
      buf = done ? "" : (lines.pop() ?? "");
      for (const l of lines) {
        if (!l.startsWith("data:")) continue;
        const d = l.slice(5).trim();
        if (d === "[DONE]") return;
        if (d) yield d;
      }
      if (done) return;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

/** Tira <think>...</think> de um fluxo de pedaços, mesmo com as tags partidas entre pedaços. */
export async function* stripThink(pieces: AsyncIterable<string>): AsyncIterable<string> {
  const OPEN = "<think>";
  const CLOSE = "</think>";
  let pend = "";
  let inThink = false;
  const tailPrefix = (s: string, tag: string) => {
    for (let k = Math.min(tag.length - 1, s.length); k > 0; k--) if (tag.startsWith(s.slice(-k))) return k;
    return 0;
  };
  for await (const p of pieces) {
    pend += p;
    for (;;) {
      if (inThink) {
        const i = pend.indexOf(CLOSE);
        if (i < 0) {
          pend = pend.slice(pend.length - tailPrefix(pend, CLOSE));
          break;
        }
        pend = pend.slice(i + CLOSE.length);
        inThink = false;
      } else {
        const i = pend.indexOf(OPEN);
        if (i >= 0) {
          if (i > 0) yield pend.slice(0, i);
          pend = pend.slice(i + OPEN.length);
          inThink = true;
          continue;
        }
        const k = tailPrefix(pend, OPEN);
        const out = pend.slice(0, pend.length - k);
        pend = pend.slice(pend.length - k);
        if (out) yield out;
        break;
      }
    }
  }
  if (!inThink && pend) yield pend;
}

async function* deltas(res: Response): AsyncIterable<string> {
  if (!res.body) throw new AIError("IA_INDISPONIVEL", "resposta sem corpo");
  for await (const d of readSse(res.body)) {
    let j: { choices?: { delta?: { content?: string | null }; message?: { content?: string | null } }[] };
    try {
      j = JSON.parse(d);
    } catch {
      continue; // linha que não é JSON (comentário, keep-alive)
    }
    const c = j.choices?.[0]?.delta?.content ?? j.choices?.[0]?.message?.content;
    if (typeof c === "string" && c) yield c;
  }
}

const abortado = (e: unknown, signal?: AbortSignal) => signal?.aborted || (e instanceof Error && e.name === "AbortError" && !!signal?.aborted);

/**
 * Resposta da conversa EM FLUXO (pedaços de texto, sem raciocínio). Se o fluxo falhar antes do primeiro
 * pedaço, tenta uma vez sem fluxo. Cancelamento pelo `signal` interrompe sem tentar de novo.
 */
export async function* streamReply(messages: Msg[], o: Opts = {}): AsyncIterable<string> {
  let algum = false;
  try {
    const res = await post(messages, o, true);
    for await (const p of stripThink(deltas(res))) {
      algum = true;
      yield p;
    }
    return;
  } catch (e) {
    if (algum || abortado(e, o.signal) || (e instanceof AIError && e.code === "IA_SEM_CHAVE")) throw e;
    console.warn("[nvidia] fluxo falhou antes do primeiro pedaço; tentando sem fluxo:", codigoErro(e));
  }
  const text = await complete(messages, o);
  if (text) yield text;
}

/** Código seguro para log: status HTTP, código gRPC ou nome do erro. Nunca o texto da conversa. */
export function codigoErro(e: unknown): string {
  if (e instanceof AIError) return `${e.code}${e.status != null ? `:${e.status}` : ""}`;
  if (e && typeof e === "object" && "code" in e) return `code:${String((e as { code: unknown }).code)}`;
  return e instanceof Error ? e.name : "desconhecido";
}
