import { NextResponse } from "next/server";
import type { VozesResposta } from "@/lib/types";
import { VOZES_PADRAO } from "@/lib/vozes";
import { santaVoice } from "@/lib/server/env";
import { MSG, bad, checarCodigo, configIncompleta, readJson } from "@/lib/server/http";
import { codigoErro } from "@/lib/server/nvidia";
import { getProvider, nvidiaProvider } from "@/lib/server/provider";
import { allow, clientIp } from "@/lib/server/ratelimit";
import { VozesPedidoSchema } from "@/lib/server/schemas";

export const runtime = "nodejs";

const CACHE_MS = 10 * 60_000;
let cache: { at: number; vozes: string[] } | null = null;

/** Lista de vozes do provedor (também serve para validar o código de acesso). Reserva: VOZES_PADRAO. */
export async function POST(req: Request) {
  if (configIncompleta()) return bad(MSG.config, 500);
  const parsed = VozesPedidoSchema.safeParse(await readJson(req));
  if (!parsed.success) return bad(MSG.invalido, 400);
  const erro = await checarCodigo(req, parsed.data.codigo);
  if (erro) return erro;
  if (!allow("voz", clientIp(req))) return bad(MSG.vozLimite, 429);

  // Só a lista real fica guardada um tempo (economiza a cota); simulado e testes sempre perguntam.
  const provider = getProvider(req);
  const real = provider === nvidiaProvider;
  let vozes: string[] = [];
  if (real && cache && Date.now() - cache.at < CACHE_MS) vozes = cache.vozes;
  else {
    try {
      vozes = await provider.listVoices();
      if (real && vozes.length) cache = { at: Date.now(), vozes };
    } catch (e) {
      console.warn("[vozes] lista indisponível, usando a reserva:", codigoErro(e));
    }
  }
  if (!vozes.length) vozes = VOZES_PADRAO.map((v) => v.id);
  const body: VozesResposta = { vozes, padrao: santaVoice() };
  return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
}
