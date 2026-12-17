/**
 * Rosto detectado numa foto (MediaPipe Face Landmarker, no próprio aparelho). Guardado no IndexedDB junto da foto
 * (fotos.ts: salvarRosto/lerRosto) para a ligação começar sem detectar de novo.
 */
export const ROSTO_PONTOS = 478;

export type Rosto = {
  v: 1;
  /** Tamanho da foto (px) em que os pontos foram medidos. */
  w: number;
  h: number;
  /** 478 pontos × (x, y, z), em px da foto. z: profundidade na mesma escala de x (negativo = mais perto da câmera). */
  pts: number[];
};

/** Confere um rosto lido do armazenamento (JSON de versões antigas ou corrompido vira null). */
export function rostoValido(r: unknown): r is Rosto {
  if (!r || typeof r !== "object") return false;
  const o = r as Partial<Rosto>;
  return (
    o.v === 1 &&
    typeof o.w === "number" &&
    typeof o.h === "number" &&
    o.w > 0 &&
    o.h > 0 &&
    Array.isArray(o.pts) &&
    o.pts.length === ROSTO_PONTOS * 3 &&
    o.pts.every((n) => typeof n === "number" && Number.isFinite(n))
  );
}
