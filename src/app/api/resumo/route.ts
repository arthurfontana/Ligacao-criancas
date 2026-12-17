import type { ResumoResposta } from "@/lib/types";
import { verifyCallToken } from "@/lib/server/auth";
import { mockOn } from "@/lib/server/env";
import { MSG, bad, erroOpenAI, mockFlag, ok, readJson } from "@/lib/server/http";
import { resumir } from "@/lib/server/openai";
import { limparResumo, summaryPrompt } from "@/lib/server/prompts";
import { allow, clientIp } from "@/lib/server/ratelimit";
import { ResumoPedidoSchema } from "@/lib/server/schemas";

export const runtime = "nodejs";
export const maxDuration = 30;

/** Resumo curto da ligação para os pais, a partir da transcrição que o navegador manda. Nada fica guardado. */
export async function POST(req: Request) {
  const parsed = ResumoPedidoSchema.safeParse(await readJson(req));
  if (!parsed.success) return bad(MSG.invalido, 400);
  const { token, cfg, messages, pedidos } = parsed.data;
  const t = verifyCallToken(token);
  if (!t.ok) return bad(t.motivo === "expirada" ? MSG.expirada : MSG.credencial, 401);
  if (!allow("resumo", clientIp(req))) return bad(MSG.resumoLimite, 429);

  if (mockOn()) {
    if (mockFlag(req, "resumo-erro")) return bad("Não consegui preparar o resumo agora.", 502);
    return ok({ resumo: `Resumo simulado: ${pedidos.join("; ") || "sem pedidos"}.` } satisfies ResumoResposta);
  }
  try {
    const { instrucoes, entrada } = summaryPrompt(cfg, messages, pedidos);
    const texto = limparResumo(await resumir(instrucoes, entrada));
    if (!texto) return bad("Não consegui preparar o resumo agora.", 502);
    return ok({ resumo: texto } satisfies ResumoResposta);
  } catch (e) {
    return erroOpenAI(e, "resumo");
  }
}
