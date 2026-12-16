import { NextResponse } from "next/server";
import type { SessaoResposta } from "@/lib/types";
import { isVozId } from "@/lib/vozes";
import { signCallToken, VALIDADE_EXTRA_MS } from "@/lib/server/auth";
import { maxMinutes, santaVoice } from "@/lib/server/env";
import { MSG, bad, checarCodigo, configIncompleta, readJson } from "@/lib/server/http";
import { allow, clientIp } from "@/lib/server/ratelimit";
import { SessaoPedidoSchema } from "@/lib/server/schemas";

export const runtime = "nodejs";

/** Começo da ligação: confere o código dos pais e devolve a credencial temporária (uma ligação). */
export async function POST(req: Request) {
  if (configIncompleta()) return bad(MSG.config, 500);
  const parsed = SessaoPedidoSchema.safeParse(await readJson(req));
  if (!parsed.success) return bad(MSG.invalido, 400);
  const erro = await checarCodigo(req, parsed.data.codigo);
  if (erro) return erro;
  if (!allow("sessao", clientIp(req))) return bad(MSG.sessaoLimite, 429);

  const iat = Date.now();
  const minutos = maxMinutes();
  const maxMs = Math.round(minutos * 60_000);
  const pedida = parsed.data.voz;
  const body: SessaoResposta = {
    token: signCallToken({ iat, maxMs }),
    expiraEm: iat + maxMs + VALIDADE_EXTRA_MS,
    maxMinutos: minutos,
    voz: pedida && isVozId(pedida) ? pedida : santaVoice(),
  };
  return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
}
