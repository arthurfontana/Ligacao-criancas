import "server-only";
import { NextResponse } from "next/server";
import type { LiveEvent } from "@/lib/types";
import { codeMatches } from "./auth";
import { accessCode, apiKey, mockOn } from "./env";
import { blocked, clientIp, hit } from "./ratelimit";

/** Ajudantes comuns das rotas: erro JSON, corpo JSON, código de acesso e resposta NDJSON em fluxo. */

export const MSG = {
  invalido: "Pedido inválido.",
  config: "Configuração incompleta: defina APP_ACCESS_CODE (ou APP_PASSWORD) e NVIDIA_API_KEY na Vercel.",
  codigo: "Código de acesso incorreto.",
  codigoLimite: "Muitas tentativas com o código errado. Tente mais tarde.",
  sessaoLimite: "Muitas ligações nesta hora. Tente mais tarde.",
  turnoLimite: "Muitas falas nesta hora. Tente mais tarde.",
  vozLimite: "Muitos testes de voz nesta hora. Tente mais tarde.",
  resumoLimite: "Muitos resumos nesta hora. Tente mais tarde.",
  credencial: "A ligação não foi reconhecida. Comece uma nova ligação.",
  expirada: "A ligação expirou. Comece uma nova ligação.",
  tempo: "A ligação chegou ao tempo máximo.",
  semChave: "A IA ainda não foi configurada (falta NVIDIA_API_KEY).",
} as const;

/** Tempos ajustáveis só nos testes (a espera do código errado deixaria a suíte lenta). */
export const tempos = { codigoErradoMs: 700 };

export const bad = (error: string, status: number) =>
  NextResponse.json({ error }, { status, headers: { "cache-control": "no-store" } });

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

/** Falta o código de acesso, ou a chave (fora do simulado)? */
export const configIncompleta = () => !accessCode() || (!mockOn() && !apiKey());

/**
 * Confere o código de acesso com freio por IP: depois de 10 erros na hora, recusa sem nem comparar;
 * cada erro espera 700 ms (atrapalha quem tenta adivinhar). Devolve a resposta de erro, ou null se ok.
 */
export async function checarCodigo(req: Request, codigo: string): Promise<Response | null> {
  const ip = clientIp(req);
  if (blocked("codigoErrado", ip)) return bad(MSG.codigoLimite, 429);
  if (codeMatches(codigo)) return null;
  hit("codigoErrado", ip);
  if (tempos.codigoErradoMs > 0) await new Promise((r) => setTimeout(r, tempos.codigoErradoMs));
  return bad(MSG.codigo, 401);
}

export type Send = (ev: LiveEvent) => void;

/**
 * Resposta NDJSON em fluxo (um evento por linha). Se o cliente cancelar (barge-in, desligar),
 * o `signal` aborta o modelo e a voz, e nada mais é enviado nem registrado como falha.
 */
export function ndjson(run: (send: Send, signal: AbortSignal) => Promise<void>, onFail: (e: unknown, send: Send) => void): Response {
  const enc = new TextEncoder();
  const ac = new AbortController();
  let closed = false;
  const stream = new ReadableStream<Uint8Array>({
    cancel() {
      closed = true;
      ac.abort();
    },
    async start(controller) {
      const send: Send = (ev) => {
        if (closed) return;
        try {
          controller.enqueue(enc.encode(JSON.stringify(ev) + "\n"));
        } catch {
          closed = true;
          ac.abort();
        }
      };
      try {
        await run(send, ac.signal);
      } catch (e) {
        if (!closed && !ac.signal.aborted) onFail(e, send);
      } finally {
        try {
          controller.close();
        } catch {
          /* já cancelado pelo cliente */
        }
      }
    },
  });
  return new Response(stream, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" },
  });
}
