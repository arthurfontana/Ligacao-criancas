// Detecção do rosto (MediaPipe, no aparelho): implementação em andamento (coordenação).
import type { Rosto } from "./tipos";

/** Detecta o rosto principal da foto. null = não achou rosto (ou o aparelho não consegue detectar). */
export async function detectarRosto(foto: Blob): Promise<Rosto | null> {
  void foto;
  return null;
}
