import type { VozTesteResposta } from "@/lib/types";
import { isVozId } from "@/lib/vozes";
import { mockOn } from "@/lib/server/env";
import { MSG, bad, checarCodigo, configIncompleta, erroOpenAI, mockFlag, ok, readJson } from "@/lib/server/http";
import { criarChamada } from "@/lib/server/openai";
import { allow, clientIp } from "@/lib/server/ratelimit";
import { VozTestePedidoSchema } from "@/lib/server/schemas";
import { buildPreviewSession } from "@/lib/server/session";

export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * "Testar voz" e diagnóstico: uma sessão Realtime curtíssima, que não ouve ninguém e só diz uma frase FIXA
 * (o navegador nunca escolhe o texto). Mesma voz, mesmo modelo e mesma conexão da ligação de verdade.
 */
export async function POST(req: Request) {
  if (configIncompleta()) return bad(MSG.config, 500);
  const parsed = VozTestePedidoSchema.safeParse(await readJson(req));
  if (!parsed.success) return bad(MSG.invalido, 400);
  const { codigo, voz, velocidade, personagem, sdp } = parsed.data;
  if (!isVozId(voz)) return bad(MSG.invalido, 400);
  const erro = await checarCodigo(req, codigo);
  if (erro) return erro;
  if (!allow("voz", clientIp(req))) return bad(MSG.vozLimite, 429);

  const { session, frase } = buildPreviewSession(voz, velocidade, personagem);
  if (mockOn()) {
    if (mockFlag(req, "sessao-erro")) return bad(MSG.fora, 502);
    return ok({ sdp: "", simulado: true, frase } satisfies VozTesteResposta);
  }
  try {
    const r = await criarChamada(sdp, session, "voz-teste");
    return ok({ sdp: r.sdp, simulado: false, frase } satisfies VozTesteResposta);
  } catch (e) {
    return erroOpenAI(e, "voz-teste");
  }
}
