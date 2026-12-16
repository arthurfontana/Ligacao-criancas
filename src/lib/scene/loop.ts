/**
 * Laço de animação compartilhado pelas duas cenas: roda só quando a cena está ativa
 * (ou durante uma medição) e mede a fluidez.
 */

export interface FpsResult {
  fps: number;
  p95: number;
  drawMs: number;
}

export interface SceneLoop {
  setActive(on: boolean): void;
  isActive(): boolean;
  measureFps(ms: number): Promise<FpsResult>;
  destroy(): void;
}

/** `frame(agora, dt)` desenha um quadro; `onActive` avisa quando a cena aparece/some. */
export function createLoop(
  frame: (now: number, dtMs: number) => void,
  onActive?: (on: boolean) => void,
  startActive = true,
): SceneLoop {
  let active = startActive;
  let forced = 0;
  let raf = 0;
  let destroyed = false;
  let last = 0;
  let drawAvg = 0;
  const times: number[] = [];

  const running = () => active || forced > 0;

  function tick(now: number) {
    raf = 0;
    if (destroyed || !running()) {
      last = 0;
      return;
    }
    raf = requestAnimationFrame(tick);
    const dt = last ? Math.min(100, now - last) : 16.7;
    if (last) {
      times.push(now - last);
      if (times.length > 400) times.shift();
    }
    last = now;
    const t0 = performance.now();
    try {
      frame(now, dt);
    } catch (e) {
      // um quadro com erro não pode matar a animação inteira
      console.error("[cena] erro no quadro", e);
    }
    drawAvg = drawAvg * 0.9 + (performance.now() - t0) * 0.1;
  }

  function ensure() {
    if (!raf && !destroyed && running()) raf = requestAnimationFrame(tick);
  }

  // "visível" = rodando de fato (ativa ou em medição), para esconder a cena quando não aparece
  let shown = startActive;
  function sync() {
    const r = running();
    if (r !== shown) {
      shown = r;
      onActive?.(r);
    }
    if (r) ensure();
  }
  onActive?.(startActive);
  ensure();

  return {
    setActive(on) {
      if (on === active) return;
      active = on;
      if (on) last = 0;
      sync();
    },
    isActive: () => active,
    async measureFps(ms) {
      forced++;
      times.length = 0;
      last = 0;
      sync();
      await new Promise<void>((r) => setTimeout(r, ms));
      forced--;
      sync();
      const f = times.slice(3);
      const avg = f.reduce((a, b) => a + b, 0) / Math.max(1, f.length);
      const sorted = [...f].sort((a, b) => a - b);
      return { fps: f.length ? 1000 / avg : 0, p95: sorted[Math.floor(sorted.length * 0.95)] ?? 0, drawMs: drawAvg };
    },
    destroy() {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    },
  };
}
