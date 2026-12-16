/**
 * Boca pelo volume real da voz. Funções puras (testáveis sem navegador) e o "motorista"
 * que o Papai Noel e a cena de foto usam a cada quadro.
 */

/** Abaixo disto (RMS 0..1) a boca fica fechada: evita tremer com ruído de fundo. */
export const MOUTH_FLOOR = 0.012;
/** Neste RMS ou acima, a boca está toda aberta (voz falada fica em torno de 0,02 a 0,12). */
export const MOUTH_CEIL = 0.12;
/** Abertura de repouso (lábios fechados, mas vivos). */
export const MOUTH_REST = 0.04;
/** Constantes de tempo do suavizado: abre rápido, solta devagar. */
export const MOUTH_ATTACK_MS = 30;
export const MOUTH_RELEASE_MS = 80;

/** Volume RMS (0..1) → abertura alvo (0..1). Silêncio e valores inválidos dão 0. */
export function mouthTarget(rms: number): number {
  if (!Number.isFinite(rms) || rms <= MOUTH_FLOOR) return 0;
  const x = Math.min(1, (rms - MOUTH_FLOOR) / (MOUTH_CEIL - MOUTH_FLOOR));
  // raiz suaviza: vozes baixinhas ainda mexem a boca, e as altas não saturam cedo demais
  return Math.sqrt(x);
}

/** Um passo do suavizado exponencial (ataque ~30 ms, soltura ~80 ms), independente da taxa de quadros. */
export function mouthStep(atual: number, alvo: number, dtMs: number): number {
  const dt = Number.isFinite(dtMs) ? Math.max(0, dtMs) : 0;
  const tau = alvo > atual ? MOUTH_ATTACK_MS : MOUTH_RELEASE_MS;
  const k = 1 - Math.exp(-dt / tau);
  const v = atual + (alvo - atual) * k;
  // encosta no alvo quando falta quase nada, para a boca parar de redesenhar
  return Math.abs(alvo - v) < 0.002 ? alvo : v;
}

export interface MouthDriver {
  /** Avança um quadro e devolve a abertura (0..1). */
  update(nowMs: number, dtMs: number): number;
  setSource(fn: (() => number) | null): void;
  setSimulated(on: boolean): void;
  open(): number;
}

/**
 * Junta fonte de volume, voz simulada (sílabas aleatórias, como na referência) e suavizado.
 * Sem fonte e sem simulação, a boca vai para a abertura de repouso.
 */
export function createMouthDriver(): MouthDriver {
  let source: (() => number) | null = null;
  let simulated = false;
  let open = MOUTH_REST;
  let simTarget = MOUTH_REST;
  let nextSyl = 0;

  return {
    update(now, dt) {
      let target = MOUTH_REST;
      if (simulated) {
        if (now > nextSyl) {
          simTarget = Math.random() < 0.14 ? 0.06 : 0.25 + Math.random() * 0.75;
          nextSyl = now + 65 + Math.random() * 85;
        }
        target = simTarget;
      } else if (source) {
        let rms = 0;
        try {
          rms = source();
        } catch {
          rms = 0; // fonte quebrada não pode derrubar o laço de animação
        }
        target = Math.max(MOUTH_REST, mouthTarget(rms));
      }
      open = mouthStep(open, target, dt);
      return open;
    },
    setSource(fn) {
      source = fn;
    },
    setSimulated(on) {
      simulated = on;
      if (!on) simTarget = MOUTH_REST;
    },
    open: () => open,
  };
}
