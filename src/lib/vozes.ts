/**
 * Vozes do Magpie TTS Multilingual (NVIDIA). Usado nos dois lados (sem "server-only").
 * O id é "<LOCALE>.<Nome>" e vira o voice_name "Magpie-Multilingual.<LOCALE>.<Nome>" no servidor.
 * A fala é sempre pedida em pt-BR; uma voz EN-US fala português com sotaque.
 * A lista real vem de /api/vozes (GetRivaSynthesisConfig); esta é a reserva quando ela falha.
 */

export type VozInfo = { id: string; rotulo: string; genero: "m" | "f" };

export const VOZES_PADRAO: VozInfo[] = [
  { id: "PT-BR.Diego", rotulo: "Diego · português · masculina (recomendada)", genero: "m" },
  { id: "PT-BR.Louise", rotulo: "Louise · português · feminina", genero: "f" },
  { id: "PT-BR.Isabela", rotulo: "Isabela · português · feminina", genero: "f" },
  { id: "EN-US.Jason", rotulo: "Jason · sotaque americano · masculina", genero: "m" },
  { id: "EN-US.Leo", rotulo: "Leo · sotaque americano · masculina", genero: "m" },
  { id: "EN-US.Ray", rotulo: "Ray · sotaque americano · masculina", genero: "m" },
];

export const VOZ_PADRAO = "PT-BR.Diego";

/** Formato aceito pelo servidor: "PT-BR.Diego" ou "PT-BR.Diego.Calm". */
export const VOZ_RE = /^[A-Z]{2}-[A-Z]{2}\.[A-Za-z]{2,20}(\.[A-Za-z]{2,20})?$/;
export const isVozId = (v: unknown): v is string => typeof v === "string" && VOZ_RE.test(v);

/** Rótulo para uma voz que veio do provedor e não está na lista acima. */
export function rotuloVoz(id: string): string {
  const conhecida = VOZES_PADRAO.find((v) => v.id === id);
  if (conhecida) return conhecida.rotulo;
  const [loc, nome, emo] = id.split(".");
  const idioma = loc === "PT-BR" ? "português" : loc === "EN-US" ? "sotaque americano" : loc;
  return `${nome}${emo ? ` (${emo})` : ""} · ${idioma}`;
}

/**
 * "Tom" = velocidade de reprodução no navegador (AudioBufferSourceNode.playbackRate).
 * Abaixo de 1 a voz fica mais grave E mais devagar: é o que deixa o Diego com jeito de vovô.
 */
export const TOM_PADRAO = 0.88;
export const TOM_MIN = 0.75;
export const TOM_MAX = 1.1;

/** Silêncio que encerra a fala da criança (VAD). Crianças pequenas param no meio da frase: padrão tolerante. */
export const SILENCIO_PADRAO_MS = 1100;
export const SILENCIO_MIN_MS = 600;
export const SILENCIO_MAX_MS = 2500;
