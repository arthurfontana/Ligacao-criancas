// Sons da ligação gerados por Web Audio (portados da referência: bell, ringOnce, blip).
// Vão direto para a saída, sem passar pelo AnalyserNode da voz (o toque não mexe a boca do personagem).

/** Um "sino": senoide + triangular na oitava, ataque curto e queda exponencial. */
export function bell(ctx: BaseAudioContext, f: number, at: number, d: number, g = 0.22): void {
  try {
    const o = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    const gn = ctx.createGain();
    const g2 = ctx.createGain();
    o.type = "sine";
    o2.type = "triangle";
    o.frequency.value = f;
    o2.frequency.value = f * 2;
    g2.gain.value = 0.25;
    o.connect(gn);
    o2.connect(g2);
    g2.connect(gn);
    gn.connect(ctx.destination);
    gn.gain.setValueAtTime(0, at);
    gn.gain.linearRampToValueAtTime(g, at + 0.01);
    gn.gain.exponentialRampToValueAtTime(0.001, at + d);
    o.start(at);
    o2.start(at);
    o.stop(at + d);
    o2.stop(at + d);
  } catch {
    /* contexto fechado: sem som */
  }
}

/** Notas do "Jingle Bells" (frequência, batidas). Uma batida = 0,2 s. */
export const JINGLE: ReadonlyArray<readonly [number, number]> = [
  [659, 1],
  [659, 1],
  [659, 2],
  [659, 1],
  [659, 1],
  [659, 2],
  [659, 1],
  [784, 1],
  [523, 1.5],
  [587, 0.5],
  [659, 3],
];
const BEAT_S = 0.2;

/** Duração da frase do toque, em ms (sem a pausa entre as voltas). */
export const RING_MS = Math.round((0.05 + JINGLE.reduce((s, [, b]) => s + b * BEAT_S, 0)) * 1000);
/** Pausa entre uma volta do toque e a próxima. */
export const RING_GAP_MS = 1300;

/** Toca uma volta do "Jingle Bells". Devolve a duração em ms. */
export function ringOnce(ctx: BaseAudioContext): number {
  let t = ctx.currentTime + 0.05;
  for (const [f, b] of JINGLE) {
    bell(ctx, f, t, 0.7);
    t += b * BEAT_S;
  }
  return RING_MS;
}

/** Atender (sobe) / desligar (desce). */
export function blip(ctx: BaseAudioContext, up: boolean): void {
  const t = ctx.currentTime;
  if (up) {
    bell(ctx, 880, t, 0.25, 0.15);
    bell(ctx, 1175, t + 0.12, 0.35, 0.15);
  } else {
    bell(ctx, 620, t, 0.25, 0.15);
    bell(ctx, 440, t + 0.18, 0.4, 0.15);
  }
}
