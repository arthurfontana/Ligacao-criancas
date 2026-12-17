import type { RetratoResposta } from "@/lib/types";
import { mockOn } from "@/lib/server/env";
import { MSG, bad, checarCodigo, configIncompleta, ok, readJson } from "@/lib/server/http";
import { allow, clientIp } from "@/lib/server/ratelimit";
import { RetratoErro, gerarRetrato, retratoSimulado } from "@/lib/server/retrato";
import { RetratoPedidoSchema } from "@/lib/server/schemas";

export const runtime = "nodejs";
export const maxDuration = 120;

/** Cria um retrato realista por IA para a "foto viva" do personagem. */
export async function POST(req: Request) {
  if (configIncompleta()) return bad(MSG.config, 500);
  const parsed = RetratoPedidoSchema.safeParse(await readJson(req));
  if (!parsed.success) return bad(MSG.invalido, 400);
  const erro = await checarCodigo(req, parsed.data.codigo);
  if (erro) return erro;
  if (!allow("retrato", clientIp(req))) return bad(MSG.retratoLimite, 429);

  if (mockOn()) return ok({ imagem: retratoSimulado(), simulado: true, modelo: "simulador" } satisfies RetratoResposta);
  try {
    const { imagem, modelo } = await gerarRetrato(parsed.data);
    return ok({ imagem, simulado: false, modelo } satisfies RetratoResposta);
  } catch (e) {
    if (e instanceof RetratoErro) return bad(e.message, e.status);
    console.error("[retrato] erro inesperado");
    return bad("Não consegui criar o retrato agora. Tente de novo em instantes.", 502);
  }
}
