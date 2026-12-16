import { isVozId } from "@/lib/vozes";
import { MSG, bad, checarCodigo, configIncompleta, ndjson, readJson } from "@/lib/server/http";
import { AIError, codigoErro } from "@/lib/server/nvidia";
import { getProvider } from "@/lib/server/provider";
import { allow, clientIp } from "@/lib/server/ratelimit";
import { VozTestePedidoSchema } from "@/lib/server/schemas";

export const runtime = "nodejs";
export const maxDuration = 30;

/** Frases FIXAS do botão "Testar voz": o navegador nunca escolhe o texto (a rota não vira um TTS aberto). */
export const FRASE_PAPAI_NOEL = "Ho, ho, ho! Olá, aqui é o Papai Noel, falando lá do Polo Norte!";
export const FRASE_FOTO = "Oi! Esta é a minha voz. Gostou?";

export async function POST(req: Request) {
  if (configIncompleta()) return bad(MSG.config, 500);
  const parsed = VozTestePedidoSchema.safeParse(await readJson(req));
  if (!parsed.success) return bad(MSG.invalido, 400);
  const { codigo, voz, personagem } = parsed.data;
  if (!isVozId(voz)) return bad(MSG.invalido, 400);
  const erro = await checarCodigo(req, codigo);
  if (erro) return erro;
  if (!allow("voz", clientIp(req))) return bad(MSG.vozLimite, 429);

  const frase = personagem === "foto" ? FRASE_FOTO : FRASE_PAPAI_NOEL;
  const provider = getProvider(req);
  return ndjson(
    async (send, signal) => {
      for await (const chunk of provider.synthesize(frase, voz, signal)) send({ t: "audio", pcm: Buffer.from(chunk).toString("base64") });
      if (!signal.aborted) send({ t: "end" });
    },
    (e, send) => {
      console.error("[voz-teste]", codigoErro(e));
      const semChave = e instanceof AIError && e.code === "IA_SEM_CHAVE";
      send({ t: "error", stage: "tts", message: semChave ? MSG.semChave : "A voz do servidor não respondeu agora." });
    },
  );
}
