/**
 * Contrato da cena (o personagem na tela). Implementação: Agente C (src/lib/scene/*, src/components/scene/*).
 * Consumidores: telas (Agente T) e diagnóstico. Dono do contrato: coordenação.
 */

export type SceneMode = "idle" | "ouvindo" | "pensando" | "falando";

export interface Scene {
  /** ouvindo: inclina a cabeça e olha para a criança; pensando: olhos para cima, cabeça inclinada, sobrancelhas levantadas. */
  setMode(m: SceneMode): void;
  /** Aceno (ao atender e ao se despedir). */
  wave(ms?: number): void;
  /**
   * Fonte do volume RMS (0..1) da voz do personagem, lida a cada quadro (ex.: () => call.outputLevel()).
   * A abertura da boca segue esse valor com ataque rápido e soltura de ~80 ms, com piso no silêncio.
   */
  setLevelSource(fn: (() => number) | null): void;
  /** Voz do aparelho (sem áudio medível): boca simulada com sílabas, como na referência. */
  setSimulatedTalk(on: boolean): void;
  /** Liga/desliga o laço de animação (desligado quando a cena não aparece, ex.: área dos pais). */
  setActive(on: boolean): void;
  /** Camadas pré-renderizadas prontas (Papai Noel: 13). Foto: 1 quando a imagem carregou. */
  layersReady(): number;
  layersTotal(): number;
  /** Tempo da pré-renderização das camadas, em ms. */
  rasterMs(): number;
  /** Mede a fluidez por ms milissegundos (força o desenho mesmo inativo). */
  measureFps(ms: number): Promise<{ fps: number; p95: number; drawMs: number }>;
  /** Abertura atual da boca (0..1), para testes. */
  mouthOpen(): number;
  destroy(): void;
}

/** Fábricas exportadas por src/lib/scene/index.ts. */
export type CreateSantaScene = (root: HTMLElement) => Scene;
export type CreatePhotoScene = (root: HTMLElement, photoUrl: string) => Scene;
