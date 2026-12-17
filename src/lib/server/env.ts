import "server-only";
import { createHash } from "node:crypto";
import { VOZ_PADRAO, isVozId } from "@/lib/vozes";

/**
 * Variáveis de ambiente, lidas NA HORA DA CHAMADA (nada no topo do módulo): na Vercel e nos testes
 * o valor pode mudar sem recarregar o código. Nunca registre os valores, só os nomes.
 */

export const MODELO_PADRAO = "gpt-realtime-2.1-mini";
/** Transcrição da fala da criança (só para o painel dos pais e o resumo; o modelo de voz ouve o áudio direto). */
export const TRANSCRICAO_PADRAO = "gpt-transcribe";
export const RESUMO_PADRAO = "gpt-5.4-mini";
export type Esforco = "minimal" | "low" | "medium" | "high" | "xhigh";
const ESFORCOS: Esforco[] = ["minimal", "low", "medium", "high", "xhigh"];
/** "low": recomendado pela OpenAI para agentes de voz (latência baixa, segue bem as instruções). */
export const ESFORCO_PADRAO: Esforco = "low";

const env = (k: string) => (process.env[k] ?? "").trim();
const desligado = (v: string) => /^(off|none|0|nao|não|false)$/i.test(v);

/** Código que os pais digitam. Reserva: a senha do Business Result. */
export const accessCode = () => env("APP_ACCESS_CODE") || env("APP_PASSWORD");

/** Chave da OpenAI. O autor criou GPT_API_KEY; OPENAI_API_KEY (nome padrão) também serve. */
export const apiKey = () => env("GPT_API_KEY") || env("OPENAI_API_KEY");

/** Simulador: só fora de produção, para E2E e para rodar sem chave. */
export const mockOn = () => process.env.LIVE_MOCK === "1" && process.env.VERCEL_ENV !== "production";

/**
 * Segredo que assina a credencial da ligação. Sem AUTH_SECRET, deriva da chave da OpenAI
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

/** Modelo de voz em tempo real. */
export const realtimeModel = () => env("SANTA_MODEL") || MODELO_PADRAO;

/** Esforço de raciocínio do modelo de voz ("off" para não mandar o campo). */
export function reasoningEffort(): Esforco | null {
  const v = env("SANTA_REASONING").toLowerCase();
  if (desligado(v)) return null;
  return (ESFORCOS as string[]).includes(v) ? (v as Esforco) : ESFORCO_PADRAO;
}

/** Modelo da transcrição da criança ("off" desliga: o painel mostra só as falas do personagem). */
export function transcribeModel(): string | null {
  const v = env("OPENAI_TRANSCRIBE_MODEL");
  if (desligado(v)) return null;
  return v || TRANSCRICAO_PADRAO;
}

/** Modelo de texto do resumo para os pais. */
export const summaryModel = () => env("OPENAI_SUMMARY_MODEL") || RESUMO_PADRAO;

/** Modelo de imagem do retrato realista. */
export const IMAGEM_PADRAO = "gpt-image-2";
export const imageModel = () => env("OPENAI_IMAGE_MODEL") || IMAGEM_PADRAO;

export const baseUrl = () => (env("OPENAI_BASE_URL") || "https://api.openai.com/v1").replace(/\/$/, "");
