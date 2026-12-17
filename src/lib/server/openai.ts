import "server-only";
import { apiKey, baseUrl, summaryModel } from "./env";
import { simplificar, type RealtimeSession } from "./session";

/**
 * Chamadas HTTP à OpenAI feitas pelo servidor (a chave fica aqui):
 * - criarChamada: ponte WebRTC ("unified interface"): a oferta SDP do celular + a sessão vão para
 *   POST /v1/realtime/calls (multipart "sdp" e "session"); volta a resposta SDP. O áudio segue direto.
 * - resumir: POST /v1/responses com um modelo de texto pequeno.
 * Logs só com status e códigos, nunca com o conteúdo.
 */

export type CodigoErro = "sem_chave" | "recusado" | "limite" | "indisponivel";

export class OpenAIError extends Error {
  constructor(
    public code: CodigoErro,
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 15_000;

/** Tempo e fetch injetáveis nos testes. */
export const deps = { fetch: (...a: Parameters<typeof fetch>) => fetch(...a) };

async function lerErro(r: Response): Promise<string> {
  try {
    const j = (await r.json()) as { error?: { message?: string; code?: string; param?: string } };
    return [j.error?.code, j.error?.param, j.error?.message].filter(Boolean).join(" · ").slice(0, 300);
  } catch {
    return "";
  }
}

function erroDeStatus(status: number, detalhe: string): OpenAIError {
  if (status === 401 || status === 403) return new OpenAIError("sem_chave", status, `chave recusada (${status})`);
  if (status === 429) return new OpenAIError("limite", status, `limite ou créditos (${status}) ${detalhe}`);
  if (status === 400 || status === 404 || status === 422) return new OpenAIError("recusado", status, `pedido recusado (${status}) ${detalhe}`);
  return new OpenAIError("indisponivel", status, `indisponível (${status})`);
}

async function post(path: string, init: RequestInit): Promise<Response> {
  const key = apiKey();
  if (!key) throw new OpenAIError("sem_chave", 0, "GPT_API_KEY vazia");
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    return await deps.fetch(`${baseUrl()}${path}`, {
      ...init,
      method: "POST",
      headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${key}` },
      signal: ac.signal,
    });
  } catch {
    throw new OpenAIError("indisponivel", 0, "sem conexão com a OpenAI");
  } finally {
    clearTimeout(t);
  }
}

/**
 * Cria a chamada WebRTC e devolve a resposta SDP. Se a OpenAI recusar um campo opcional (400 com raciocínio
 * ou transcrição), tenta de novo uma vez sem ele: a ligação vale mais do que o enfeite.
 */
export async function criarChamada(sdp: string, session: RealtimeSession, tag = "sessao"): Promise<{ sdp: string; callId: string | null }> {
  let atual: RealtimeSession | null = session;
  for (let tentativa = 0; atual && tentativa < 3; tentativa++) {
    const fd = new FormData();
    fd.set("sdp", sdp);
    fd.set("session", JSON.stringify(atual));
    const t0 = Date.now();
    const r = await post("/realtime/calls", { body: fd, headers: { accept: "application/sdp" } });
    if (r.ok) {
      const resposta = await r.text();
      const callId = r.headers.get("location")?.split("/").pop() ?? null;
      console.info(`[${tag}] chamada criada em ${Date.now() - t0} ms${tentativa ? ` (simplificada ${tentativa}x)` : ""}`);
      if (!resposta.trim().startsWith("v=")) throw new OpenAIError("indisponivel", r.status, "resposta SDP inválida");
      return { sdp: resposta, callId };
    }
    const detalhe = await lerErro(r);
    const erro = erroDeStatus(r.status, detalhe);
    console.warn(`[${tag}] OpenAI ${r.status}: ${detalhe || "sem detalhe"}`);
    if (r.status !== 400) throw erro;
    atual = simplificar(atual, detalhe);
    if (!atual) throw erro;
  }
  throw new OpenAIError("recusado", 400, "pedido recusado");
}

type RespostaTexto = { output?: { type?: string; content?: { type?: string; text?: string }[] }[]; output_text?: string };

/** Resumo para os pais (modelo de texto pequeno, raciocínio baixo). */
export async function resumir(instrucoes: string, entrada: string): Promise<string> {
  const r = await post("/responses", {
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: summaryModel(),
      instructions: instrucoes,
      input: entrada,
      reasoning: { effort: "low" },
      max_output_tokens: 1200,
      store: false,
    }),
  });
  if (!r.ok) {
    const detalhe = await lerErro(r);
    console.warn(`[resumo] OpenAI ${r.status}: ${detalhe || "sem detalhe"}`);
    throw erroDeStatus(r.status, detalhe);
  }
  const j = (await r.json()) as RespostaTexto;
  if (typeof j.output_text === "string" && j.output_text.trim()) return j.output_text;
  const partes: string[] = [];
  for (const item of j.output ?? []) for (const c of item.content ?? []) if (c.type === "output_text" && c.text) partes.push(c.text);
  return partes.join(" ");
}
