import type { SessaoResposta } from "@/lib/types";
import { isVozId } from "@/lib/vozes";
import { signCallToken, turnoForaDoTempo, verifyCallToken, VALIDADE_EXTRA_MS } from "@/lib/server/auth";
import { maxMinutes, mockOn, realtimeModel } from "@/lib/server/env";
import { MSG, bad, checarCodigo, configIncompleta, erroOpenAI, mockFlag, ok, readJson } from "@/lib/server/http";
import { criarChamada } from "@/lib/server/openai";
import { allow, clientIp } from "@/lib/server/ratelimit";
import { SessaoPedidoSchema } from "@/lib/server/schemas";
import { buildSession } from "@/lib/server/session";

export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * Começo (com o código dos pais) ou reconexão (com a credencial) de uma ligação.
 * Monta as instruções do personagem e a sessão aqui, manda a oferta SDP do celular para a OpenAI
 * (POST /v1/realtime/calls, com a chave) e devolve a resposta SDP. O áudio segue direto celular ↔ OpenAI.
 */
export async function POST(req: Request) {
  if (configIncompleta()) return bad(MSG.config, 500);
  const parsed = SessaoPedidoSchema.safeParse(await readJson(req));
  if (!parsed.success) return bad(MSG.invalido, 400);
  const { codigo, token, cfg, voz, sdp, historico, notas } = parsed.data;
  if (!isVozId(voz.voz)) return bad(MSG.invalido, 400);

  const now = Date.now();
  let iat = now;
  let maxMs = Math.round(maxMinutes() * 60_000);
  let credencial = token ?? "";
  if (token) {
    const t = verifyCallToken(token, now);
    if (!t.ok) return bad(t.motivo === "expirada" ? MSG.expirada : MSG.credencial, 401);
    if (turnoForaDoTempo(t, now)) return bad(MSG.tempo, 401);
    if (!allow("sessaoCredencial", t.id, now)) return bad(MSG.sessaoLimite, 429);
    iat = t.iat;
    maxMs = t.maxMs;
  } else {
    const erro = await checarCodigo(req, codigo ?? "");
    if (erro) return erro;
    credencial = signCallToken({ iat, maxMs });
  }
  if (!allow("sessao", clientIp(req), now)) return bad(MSG.sessaoLimite, 429);

  const session = buildSession(cfg, voz, { historico: token ? historico : undefined, notas, elapsedMs: now - iat, maxMs });
  const base = { token: credencial, expiraEm: iat + maxMs + VALIDADE_EXTRA_MS, maxMinutos: maxMs / 60_000, inicio: iat, modelo: session.model };

  if (mockOn()) {
    if (mockFlag(req, "sessao-erro")) return bad(MSG.fora, 502);
    return ok({ ...base, sdp: "", simulado: true } satisfies SessaoResposta);
  }
  try {
    const r = await criarChamada(sdp, session, token ? "reconexao" : "sessao");
    return ok({ ...base, sdp: r.sdp, simulado: false, modelo: realtimeModel() } satisfies SessaoResposta);
  } catch (e) {
    return erroOpenAI(e, "sessao");
  }
}
