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

/** Foto viva (src/lib/scene/vivo): a foto do personagem ganha vida (boca pela voz, piscar, cabeça, respiração). */
export type LivePhotoOptions = {
  /** Rosto já detectado nesta foto. Ausente/null: a cena mostra a foto parada, detecta no aparelho e só então anima. */
  rosto?: import("@/lib/rosto/tipos").Rosto | null;
  /** Avisa o rosto detectado pela própria cena (para guardar e não detectar de novo). null = a foto não tem rosto. */
  onRosto?: (r: import("@/lib/rosto/tipos").Rosto | null) => void;
};
export type CreateLivePhotoScene = (root: HTMLElement, photoUrl: string, opts?: LivePhotoOptions) => Scene;

/** Avatar 3D realista (Gaussian splat do LAM, src/lib/scene/avatar3d.ts). Sem WebGL ou com o arquivo ruim: avisa por onFalha. */
export type Avatar3DOptions = {
  /** Imagem de fundo atrás da cabeça (opcional). */
  fundoUrl?: string;
  /** O avatar não pôde ser mostrado (sem WebGL, zip inválido…): quem criou a cena troca por outra. */
  onFalha?: (motivo: string) => void;
};
export type CreateAvatar3DScene = (root: HTMLElement, zipUrl: string, opts?: Avatar3DOptions) => Scene;
