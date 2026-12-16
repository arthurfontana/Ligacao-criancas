import "server-only";
import { createHash } from "node:crypto";
import { VOZ_PADRAO, isVozId } from "@/lib/vozes";

/**
 * Variáveis de ambiente, lidas NA HORA DA CHAMADA (nada no topo do módulo): na Vercel e nos testes
 * o valor pode mudar sem recarregar o código. Nunca registre os valores, só os nomes.
 */

/** Parakeet 1.1b RNNT Multilingual (streaming, com pt-BR). */
export const PARAKEET_MULTILINGUE = "71203149-d3b7-4460-8231-1be2543a1fca";
/** Nemotron ASR Streaming do Business Result: só inglês. Se vier copiado de lá, é ignorado. */
export const NEMOTRON_ASR_INGLES = "bb0837de-8c7b-481f-9ec8-ef5663e9c1fa";
/** Magpie TTS Multilingual. */
export const MAGPIE_MULTILINGUE = "877104f7-e885-42b9-8de8-f6e4c6303969";
export const MODELO_PADRAO = "nvidia/nemotron-3.5-lightning-30b-a3b";

const env = (k: string) => (process.env[k] ?? "").trim();

/** Código que os pais digitam. Reserva: a senha do Business Result. */
export const accessCode = () => env("APP_ACCESS_CODE") || env("APP_PASSWORD");

export const apiKey = () => env("NVIDIA_API_KEY");

/** Provedor simulado: só fora de produção, para E2E e para rodar sem chave. */
export const mockOn = () => process.env.LIVE_MOCK === "1" && process.env.VERCEL_ENV !== "production";

/**
 * Segredo que assina a credencial da ligação. Sem AUTH_SECRET, deriva da chave da NVIDIA
 * (a chave nunca sai do servidor, então o derivado também não). No simulado sem chave, um fixo.
 */
export function authSecret(): string {
  const s = env("AUTH_SECRET");
  if (s) return s;
  const key = apiKey();
  if (key) return createHash("sha256").update("ligacao-criancas:" + key).digest("hex");
  if (mockOn()) return createHash("sha256").update("ligacao-criancas:simulado").digest("hex");
  return "";
}

/** Duração máxima da ligação em minutos: aceita decimal (0.3 nos testes), entre 0,1 e 30; padrão 10. */
export function maxMinutes(): number {
  const n = Number(env("CALL_MAX_MINUTES").replace(",", "."));
  if (!env("CALL_MAX_MINUTES") || !Number.isFinite(n)) return 10;
  return Math.min(30, Math.max(0.1, n));
}

export const santaVoice = () => {
  const v = env("SANTA_VOICE");
  return isVozId(v) ? v : VOZ_PADRAO;
};

/** Modelos de texto da conversa em ordem de preferência (lista por vírgula; 404/410 pulam para o próximo). */
export function liveModels(): string[] {
  const raw = env("SANTA_MODEL") || env("NVIDIA_LIVE_MODEL") || MODELO_PADRAO;
  const list = raw.split(",").map((m) => m.trim()).filter(Boolean);
  return list.length ? list : [MODELO_PADRAO];
}

let avisouAsrIngles = false;
export function asrFunctionId(): string {
  const id = env("NVIDIA_ASR_FUNCTION_ID");
  if (id === NEMOTRON_ASR_INGLES) {
    // Copiado do Business Result: aquele transcritor é só inglês. Avisa uma vez e usa o multilíngue.
    if (!avisouAsrIngles) console.warn("[env] NVIDIA_ASR_FUNCTION_ID aponta para o transcritor em inglês; usando o Parakeet multilíngue.");
    avisouAsrIngles = true;
    return PARAKEET_MULTILINGUE;
  }
  return id || PARAKEET_MULTILINGUE;
}

export const ttsFunctionId = () => env("NVIDIA_TTS_FUNCTION_ID") || MAGPIE_MULTILINGUE;

export const baseUrl = () => (env("NVIDIA_BASE_URL") || "https://integrate.api.nvidia.com/v1").replace(/\/$/, "");
