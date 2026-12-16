import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { accessCode, authSecret } from "./env";

/**
 * Código de acesso dos pais e credencial temporária de uma ligação (HMAC-SHA256).
 * A credencial é "base64url(JSON).assinatura": não guarda nada no servidor e vale para uma ligação só.
 */

/** Depois do tempo máximo ainda cabem o toque e o resumo. */
export const VALIDADE_EXTRA_MS = 15 * 60_000;
/** Turnos aceitos até um pouco depois do tempo máximo (a despedida pode estar no meio). */
export const FOLGA_TURNO_MS = 2 * 60_000;

const hmac = (secret: string, data: string) => createHmac("sha256", secret).update(data).digest();
const b64url = (b: Buffer) => b.toString("base64url");

function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Compara o código digitado sem vazar tempo (os dois lados viram HMAC de mesmo tamanho). */
export function codeMatches(dado: unknown): boolean {
  const esperado = accessCode();
  if (!esperado || typeof dado !== "string" || !dado.trim()) return false;
  const k = "ligacao-codigo";
  return safeEqual(hmac(k, dado.trim()), hmac(k, esperado));
}

type Payload = { v: 1; iat: number; maxMs: number; exp: number; n: string };
export type CallToken = { ok: true; iat: number; exp: number; maxMs: number; id: string };
export type TokenCheck = CallToken | { ok: false; motivo: "invalida" | "expirada" };

export function signCallToken({ iat, maxMs }: { iat: number; maxMs: number }, secret = authSecret()): string {
  if (!secret) throw new Error("segredo da credencial vazio");
  const p: Payload = { v: 1, iat, maxMs, exp: iat + maxMs + VALIDADE_EXTRA_MS, n: randomBytes(9).toString("base64url") };
  const body = b64url(Buffer.from(JSON.stringify(p)));
  return `${body}.${b64url(hmac(secret, "lc1." + body))}`;
}

export function verifyCallToken(token: unknown, now = Date.now(), secret = authSecret()): TokenCheck {
  const invalida = { ok: false, motivo: "invalida" } as const;
  if (!secret || typeof token !== "string" || token.length > 600) return invalida;
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined) return invalida;
  if (!safeEqual(Buffer.from(sig), Buffer.from(b64url(hmac(secret, "lc1." + body))))) return invalida;
  let p: Payload;
  try {
    p = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return invalida;
  }
  const num = (x: unknown) => typeof x === "number" && Number.isFinite(x);
  if (p?.v !== 1 || !num(p.iat) || !num(p.maxMs) || !num(p.exp) || typeof p.n !== "string") return invalida;
  if (p.iat > now + 60_000 || p.exp !== p.iat + p.maxMs + VALIDADE_EXTRA_MS) return invalida;
  if (now >= p.exp) return { ok: false, motivo: "expirada" };
  return { ok: true, iat: p.iat, exp: p.exp, maxMs: p.maxMs, id: sig.slice(0, 16) };
}

/** Turno depois do tempo máximo (mais a folga da despedida)? */
export const turnoForaDoTempo = (t: CallToken, now = Date.now()) => now > t.iat + t.maxMs + FOLGA_TURNO_MS;
