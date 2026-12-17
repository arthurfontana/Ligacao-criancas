import "server-only";
import { NextResponse } from "next/server";
import { codeMatches } from "./auth";
import { accessCode, apiKey, mockOn } from "./env";
import { OpenAIError } from "./openai";
import { blocked, clientIp, hit } from "./ratelimit";

/** Ajudantes comuns das rotas: erro JSON, corpo JSON, código de acesso e erros da OpenAI. */

export const MSG = {
  invalido: "Pedido inválido.",
  config: "Configuração incompleta: defina APP_ACCESS_CODE (ou APP_PASSWORD) e GPT_API_KEY na Vercel.",
  codigo: "Código de acesso incorreto.",
  codigoLimite: "Muitas tentativas com o código errado. Tente mais tarde.",
  sessaoLimite: "Muitas ligações nesta hora. Tente mais tarde.",
  vozLimite: "Muitos testes de voz nesta hora. Tente mais tarde.",
  resumoLimite: "Muitos resumos nesta hora. Tente mais tarde.",
  retratoLimite: "Muitos retratos nesta hora. Tente mais tarde.",
  credencial: "A ligação não foi reconhecida. Comece uma nova ligação.",
  expirada: "A ligação expirou. Comece uma nova ligação.",
  tempo: "A ligação chegou ao tempo máximo.",
  semChave: "A chave da OpenAI foi recusada. Confira GPT_API_KEY na Vercel.",
  semCredito: "A OpenAI recusou por limite de uso ou falta de créditos. Confira o saldo na conta da OpenAI.",
  recusado: "A OpenAI recusou a configuração da ligação. Rode o Diagnóstico e mande o relatório.",
  fora: "Não consegui falar com a OpenAI agora. Tente de novo em instantes.",
} as const;

/** Tempos ajustáveis só nos testes (a espera do código errado deixaria a suíte lenta). */
export const tempos = { codigoErradoMs: 700 };

export const bad = (error: string, status: number) =>
  NextResponse.json({ error }, { status, headers: { "cache-control": "no-store" } });

export const ok = (body: unknown) => NextResponse.json(body, { headers: { "cache-control": "no-store" } });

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

/** Erro da OpenAI → resposta para o navegador (502 = o provedor falhou; o navegador mostra "Tentar de novo"). */
export function erroOpenAI(e: unknown, tag: string): Response {
  if (e instanceof OpenAIError) {
    if (e.code === "sem_chave") return bad(MSG.semChave, 502);
    if (e.code === "limite") return bad(MSG.semCredito, 502);
    if (e.code === "recusado") return bad(MSG.recusado, 502);
    return bad(MSG.fora, 502);
  }
  console.error(`[${tag}] erro inesperado`);
  return bad(MSG.fora, 502);
}

/** Falhas controladas pelo cabeçalho x-mock, só no simulado (E2E). */
export const mockFlag = (req: Request, flag: string) => mockOn() && (req.headers.get("x-mock") ?? "").split(",").includes(flag);
