import { isVozId } from "@/lib/vozes";
import { turnoForaDoTempo, verifyCallToken } from "@/lib/server/auth";
import { MSG, bad, ndjson } from "@/lib/server/http";
import { getProvider } from "@/lib/server/provider";
import { allow, clientIp } from "@/lib/server/ratelimit";
import { MAX_AUDIO, TurnoMetaSchema } from "@/lib/server/schemas";
import { runTurno, turnoFail } from "@/lib/server/turno";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Um turno da ligação (multipart: "meta" em JSON e, na ação "turno", "audio" WAV 16 kHz).
 * Responde NDJSON em fluxo: heard? → (reply → audio*)+ → tool* → end, ou error.
 */
export async function POST(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return bad(MSG.invalido, 400);
  }
  let raw: unknown = null;
  try {
    const m = form.get("meta");
    raw = typeof m === "string" ? JSON.parse(m) : null;
  } catch {
    /* meta inválida */
  }
  const parsed = TurnoMetaSchema.safeParse(raw);
  if (!parsed.success) return bad(MSG.invalido, 400);
  const meta = parsed.data;

  const token = verifyCallToken(meta.token);
  if (!token.ok) return bad(token.motivo === "expirada" ? MSG.expirada : MSG.credencial, 401);
  if (turnoForaDoTempo(token)) return bad(MSG.tempo, 401);

  if (!isVozId(meta.voz)) return bad(MSG.invalido, 400);
  const audio = form.get("audio");
  const file = audio && typeof audio !== "string" ? audio : null;
  if (meta.action === "turno" && !file) return bad(MSG.invalido, 400);
  if (meta.action === "texto" && !meta.texto?.trim()) return bad(MSG.invalido, 400);
  if (meta.action === "responder" && !meta.instrucao?.trim() && !meta.messages.length) return bad(MSG.invalido, 400);
  if (file && file.size > MAX_AUDIO) return bad("Fala longa demais.", 413);

  if (!allow("turnoCredencial", token.id) || !allow("turno", clientIp(req))) return bad(MSG.turnoLimite, 429);

  const wav = meta.action === "turno" && file ? new Uint8Array(await file.arrayBuffer()) : null;
  const provider = getProvider(req);
  return ndjson((send, signal) => runTurno({ meta, wav, provider, token }, send, signal), turnoFail(meta));
}
