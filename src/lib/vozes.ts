/**
 * Vozes da OpenAI Realtime API (gpt-realtime-2.1-mini). Usado nos dois lados (sem "server-only").
 * A OpenAI recomenda `marin` e `cedar` pela qualidade; `cedar` é a masculina que mais lembra um vovô.
 * Um id de voz personalizada da OpenAI ("voice_…") também é aceito (ver docs/VOZ.md).
 * A voz NÃO pode mudar depois que o personagem falou pela primeira vez na ligação.
 */

export type VozInfo = { id: string; rotulo: string; genero: "m" | "f" | "n" };

export const VOZES: VozInfo[] = [
  { id: "cedar", rotulo: "Cedar · masculina, grave e calorosa (recomendada para o Papai Noel)", genero: "m" },
  { id: "ash", rotulo: "Ash · masculina, clara", genero: "m" },
  { id: "ballad", rotulo: "Ballad · masculina, expressiva", genero: "m" },
  { id: "echo", rotulo: "Echo · masculina, suave", genero: "m" },
  { id: "verse", rotulo: "Verse · masculina, animada", genero: "m" },
  { id: "marin", rotulo: "Marin · feminina, natural (recomendada para vovós e fadas)", genero: "f" },
  { id: "coral", rotulo: "Coral · feminina, calorosa", genero: "f" },
  { id: "sage", rotulo: "Sage · feminina, calma", genero: "f" },
  { id: "shimmer", rotulo: "Shimmer · feminina, suave", genero: "f" },
  { id: "alloy", rotulo: "Alloy · neutra", genero: "n" },
];

/** Papai Noel. */
export const VOZ_PADRAO = "cedar";
/** Personagem com foto novo (os pais trocam no editor). */
export const VOZ_PADRAO_FOTO = "marin";

const VOZ_CUSTOM_RE = /^voice_[A-Za-z0-9_-]{4,60}$/;
export const isVozId = (v: unknown): v is string => typeof v === "string" && (VOZES.some((x) => x.id === v) || VOZ_CUSTOM_RE.test(v));

export function rotuloVoz(id: string): string {
  return VOZES.find((v) => v.id === id)?.rotulo ?? `Voz personalizada (${id})`;
}

/**
 * Velocidade da fala (audio.output.speed da OpenAI): ajuste DEPOIS de gerar a voz, sem mudar o tom.
 * O jeito devagar de vovô vem principalmente das instruções; 0,95 só dá um respiro a mais.
 */
export const VELOCIDADE_PADRAO = 0.95;
export const VELOCIDADE_PADRAO_FOTO = 1.0;
export const VELOCIDADE_MIN = 0.8;
export const VELOCIDADE_MAX = 1.2;

/**
 * Paciência para esperar a criança terminar de falar (semantic_vad da OpenAI).
 * "alta" = eagerness "low" (espera até ~8 s se a frase parece incompleta): ideal para criança pequena.
 */
export type Paciencia = "alta" | "media" | "baixa";
export const PACIENCIA_PADRAO: Paciencia = "alta";
export const PACIENCIAS: { id: Paciencia; rotulo: string }[] = [
  { id: "alta", rotulo: "Bem paciente (criança pequena)" },
  { id: "media", rotulo: "Normal" },
  { id: "baixa", rotulo: "Responde rápido" },
];
export const isPaciencia = (v: unknown): v is Paciencia => v === "alta" || v === "media" || v === "baixa";
