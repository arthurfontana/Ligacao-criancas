import { NextResponse } from "next/server";
import type { ResumoResposta } from "@/lib/types";
import { verifyCallToken } from "@/lib/server/auth";
import { MSG, bad, readJson } from "@/lib/server/http";
import { AIError, codigoErro } from "@/lib/server/nvidia";
import { summaryMessages } from "@/lib/server/prompts";
import { getProvider } from "@/lib/server/provider";
import { allow, clientIp } from "@/lib/server/ratelimit";
import { ResumoPedidoSchema } from "@/lib/server/schemas";
import { cleanAll } from "@/lib/server/texto";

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
  try {
    const texto = cleanAll(await getProvider(req).complete(summaryMessages(cfg, messages, pedidos)));
    if (!texto) throw new AIError("IA_INDISPONIVEL", "resumo vazio");
    const body: ResumoResposta = { resumo: texto };
    return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("[resumo]", codigoErro(e));
    if (e instanceof AIError && e.code === "IA_SEM_CHAVE") return bad(MSG.semChave, 500);
    return bad("Não consegui preparar o resumo agora.", 502);
  }
}
