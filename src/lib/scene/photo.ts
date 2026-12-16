/**
 * Cena de foto: personagem de foto estática em tela cheia, com respiração leve e,
 * quando fala, brilho na borda e ondas discretas proporcionais ao volume.
 */
import type { Scene, SceneMode } from "./api";
import { createLoop } from "./loop";
import { createMouthDriver } from "./mouth";

const BARS = 21;

export function createPhotoScene(root: HTMLElement, photoUrl: string): Scene {
  const host = document.createElement("div");
  host.className = "pn-view pn-photo";
  host.setAttribute("role", "img");
  host.setAttribute("aria-label", "Personagem na videochamada");
  let bars = "";
  for (let i = 0; i < BARS; i++) bars += "<i></i>";
  host.innerHTML = `<div class="pn-photo-frame"><img class="pn-photo-img" alt="" decoding="async" draggable="false"></div>
<div class="pn-photo-glow"></div><div class="pn-photo-wave">${bars}</div><div class="pn-vig"></div>`;
  try {
    if (getComputedStyle(root).position === "static") root.style.position = "relative";
  } catch {
    /* sem estilo calculado: segue assim mesmo */
  }
  root.appendChild(host);

  const img = host.querySelector(".pn-photo-img") as HTMLImageElement;
  const glow = host.querySelector(".pn-photo-glow") as HTMLDivElement;
  const waveEl = host.querySelector(".pn-photo-wave") as HTMLDivElement;
  const barEls = Array.from(waveEl.children) as HTMLElement[];

  let destroyed = false;
  let loaded = false;
  let rasterMs = 0;
  let mode: SceneMode = "idle";
  const t0 = performance.now();
  const mouth = createMouthDriver();

  img.onload = () => {
    if (destroyed) return;
    loaded = true;
    rasterMs = Math.round(performance.now() - t0);
    host.classList.add("pn-loaded");
  };
  img.onerror = () => {
    if (destroyed) return;
    loaded = false;
    host.classList.add("pn-photo-fail"); // fundo liso em vez de imagem quebrada
  };
  img.src = photoUrl;

  let lastGlow = -1;
  const lastBar: number[] = barEls.map(() => -1);

  function draw(now: number, dt: number) {
    const o = mouth.update(now, dt);
    // 0,04 é o repouso: abaixo de ~0,06 não mostra nada
    const v = Math.max(0, (o - 0.05) / 0.95);
    const g = Math.round(v * 100) / 100;
    if (g !== lastGlow) {
      lastGlow = g;
      glow.style.opacity = String(Math.min(1, g * 1.25));
      waveEl.style.opacity = String(Math.min(1, g * 3));
    }
    if (g > 0 || lastBar.some((x) => x > 0.001)) {
      const t = now / 1000;
      for (let i = 0; i < BARS; i++) {
        // altura base em arco (mais alta no centro) com variação por barra, para parecer onda de voz
        const arc = 1 - Math.abs(i - (BARS - 1) / 2) / ((BARS - 1) / 2 + 1);
        const wob = 0.55 + 0.45 * Math.abs(Math.sin(t * (7 + (i % 5)) + i * 1.7));
        const h = Math.round(Math.min(1, g * arc * wob * 1.15) * 100) / 100;
        if (h !== lastBar[i]) {
          lastBar[i] = h;
          barEls[i].style.transform = `scaleY(${Math.max(0.06, h)})`;
        }
      }
    }
  }

  const loop = createLoop(draw, (on) => {
    host.style.visibility = on ? "visible" : "hidden";
    host.classList.toggle("pn-paused", !on);
  });

  return {
    setMode(m) {
      mode = m;
      host.dataset.mode = mode;
    },
    wave() {
      // foto não tem braço: um pulsinho de escala marca o "oi"
      host.classList.remove("pn-hello");
      void host.offsetWidth; // reinicia a animação CSS
      host.classList.add("pn-hello");
    },
    setLevelSource: (fn) => mouth.setSource(fn),
    setSimulatedTalk(on) {
      mouth.setSimulated(on);
    },
    setActive: (on) => loop.setActive(on),
    layersReady: () => (loaded ? 1 : 0),
    layersTotal: () => 1,
    rasterMs: () => rasterMs,
    measureFps: (ms) => loop.measureFps(ms),
    mouthOpen: () => mouth.open(),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      loop.destroy();
      img.onload = null;
      img.onerror = null;
      img.removeAttribute("src");
      host.remove();
    },
  };
}
