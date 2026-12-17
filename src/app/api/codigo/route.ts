import type { CodigoResposta } from "@/lib/types";
import { mockOn, realtimeModel } from "@/lib/server/env";
import { MSG, bad, checarCodigo, configIncompleta, ok, readJson } from "@/lib/server/http";
import { allow, clientIp } from "@/lib/server/ratelimit";
import { CodigoPedidoSchema } from "@/lib/server/schemas";

export const runtime = "nodejs";

/** Confere o código de acesso dos pais. Não chama a OpenAI (não gasta nada). */
export async function POST(req: Request) {
  if (configIncompleta()) return bad(MSG.config, 500);
  const parsed = CodigoPedidoSchema.safeParse(await readJson(req));
  if (!parsed.success) return bad(MSG.invalido, 400);
  const erro = await checarCodigo(req, parsed.data.codigo);
  if (erro) return erro;
  if (!allow("codigo", clientIp(req))) return bad(MSG.codigoLimite, 429);
  return ok({ ok: true, simulado: mockOn(), modelo: realtimeModel() } satisfies CodigoResposta);
}
