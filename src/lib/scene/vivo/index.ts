/**
 * Foto viva: a foto do personagem ganha vida no próprio aparelho, sem servidor.
 * Começa mostrando a foto parada (cena de foto, com brilho na fala); quando o rosto está pronto (já detectado,
 * ou detectado aqui na primeira vez), troca pelo desenho em WebGL: boca pela voz, piscar, sobrancelhas, sorriso,
 * cabeça em balanço, respiração e uma "câmera na mão" bem leve. Sem rosto ou sem WebGL, fica a foto parada.
 */
import { detectarRosto } from "@/lib/rosto/detectar";
import type { Rosto } from "@/lib/rosto/tipos";
import type { CreateLivePhotoScene, Scene, SceneMode } from "../api";
import { createLoop } from "../loop";
import { createMouthDriver } from "../mouth";
import { createPhotoScene } from "../photo";
import { criarAnimador } from "./animacao";
import { construirMalha, deformar, enquadrar } from "./malha";
import { criarRender, type VivoRender } from "./render";

type Estado = { modo: SceneMode; nivel: (() => number) | null; simulado: boolean; ativo: boolean };

function aplicar(s: Scene, e: Estado) {
  s.setMode(e.modo);
  s.setLevelSource(e.nivel);
  s.setSimulatedTalk(e.simulado);
  s.setActive(e.ativo);
}

async function carregarImagem(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.decoding = "async";
  img.crossOrigin = "anonymous";
  img.src = url;
  await img.decode();
  return img;
}

/** A cena viva em si (só existe com rosto e WebGL). Lança Error se não der para montar. */
function criarCenaViva(root: HTMLElement, img: HTMLImageElement, rosto: Rosto, t0: number): Scene {
  // o rosto foi medido numa foto de w×h; se a imagem veio em outro tamanho (foto reduzida depois), reescala
  const fx = img.naturalWidth / rosto.w;
  const fy = img.naturalHeight / rosto.h;
  const r: Rosto =
    Math.abs(fx - 1) < 1e-3 && Math.abs(fy - 1) < 1e-3
      ? rosto
      : { ...rosto, w: img.naturalWidth, h: img.naturalHeight, pts: rosto.pts.map((v, i) => (i % 3 === 1 ? v * fy : v * fx)) };
  const malha = construirMalha(r);

  const host = document.createElement("div");
  host.className = "pn-view pn-vivo";
  host.setAttribute("role", "img");
  host.setAttribute("aria-label", "Personagem na videochamada");
  const canvas = document.createElement("canvas");
  canvas.className = "pn-vivo-canvas";
  host.appendChild(canvas);
  const vig = document.createElement("div");
  vig.className = "pn-vig";
  host.appendChild(vig);
  root.appendChild(host);

  let render: VivoRender;
  try {
    render = criarRender(canvas, img, malha, (w, h) => enquadrar(malha, w, h));
  } catch (e) {
    host.remove();
    throw e;
  }
  const rasterMs = Math.round(performance.now() - t0);
  const mouth = createMouthDriver();
  const anim = criarAnimador();
  const pos = new Float32Array(malha.n * 2);
  let destruido = false;
  let abertura = 0;

  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => render.resize()) : null;
  ro?.observe(host);
  const aoGirar = () => render.resize();
  window.addEventListener("resize", aoGirar);

  function quadro(agora: number, dt: number) {
    const o = mouth.update(agora, dt);
    const pose = anim.update(agora, dt, o);
    abertura = pose.boca;
    deformar(malha, pose, pos);
    const t = agora / 1000;
    // "câmera na mão": deriva lenta de ~0,15% e zoom que respira; lembra vídeo de verdade
    const cam = { s: 1 + 0.006 * Math.sin(2 * Math.PI * 0.05 * t), dx: 0.0015 * Math.sin(2 * Math.PI * 0.07 * t + 1), dy: 0.0012 * Math.sin(2 * Math.PI * 0.09 * t + 2) };
    render.draw(pos, abertura, cam);
  }

  const loop = createLoop(quadro, (on) => {
    host.style.visibility = on ? "visible" : "hidden";
    if (on) render.resize();
  });
  // primeiro quadro já com a pose de repouso (evita canvas preto até o laço rodar)
  requestAnimationFrame((agora) => {
    if (!destruido) {
      render.resize();
      quadro(agora, 16);
      host.classList.add("pn-loaded");
    }
  });

  return {
    setMode: (m) => anim.setMode(m),
    wave: (ms) => anim.wave(ms),
    setLevelSource: (fn) => mouth.setSource(fn),
    setSimulatedTalk: (on) => mouth.setSimulated(on),
    setActive: (on) => loop.setActive(on),
    layersReady: () => 1,
    layersTotal: () => 1,
    rasterMs: () => rasterMs,
    measureFps: (ms) => loop.measureFps(ms),
    mouthOpen: () => mouth.open(),
    destroy() {
      if (destruido) return;
      destruido = true;
      loop.destroy();
      ro?.disconnect();
      window.removeEventListener("resize", aoGirar);
      render.destroy();
      host.remove();
    },
  };
}

export const createLivePhotoScene: CreateLivePhotoScene = (root, photoUrl, opts) => {
  const t0 = performance.now();
  const estado: Estado = { modo: "idle", nivel: null, simulado: false, ativo: true };
  // começa com a foto parada: aparece na hora e é a reserva se o rosto não vier
  let atual: Scene = createPhotoScene(root, photoUrl);
  let viva = false;
  let destruida = false;

  (async () => {
    let rosto: Rosto | null | undefined = opts?.rosto;
    if (!rosto) {
      let procurou = true;
      try {
        const blob = await (await fetch(photoUrl)).blob();
        rosto = await detectarRosto(blob);
      } catch (e) {
        // não deu para procurar (sem internet na 1ª vez, motor sem suporte): fica parada, tenta na próxima
        console.warn("[cena] não consegui procurar o rosto", e);
        rosto = null;
        procurou = false;
      }
      if (destruida) return;
      try {
        if (procurou) opts?.onRosto?.(rosto);
      } catch {
        /* quem guarda não pode quebrar a cena */
      }
    }
    if (!rosto || destruida) return;
    const img = await carregarImagem(photoUrl);
    if (destruida) return;
    const nova = criarCenaViva(root, img, rosto, t0);
    if (destruida) {
      nova.destroy();
      return;
    }
    aplicar(nova, estado);
    const antiga = atual;
    atual = nova;
    viva = true;
    root.dataset.vivo = "1";
    antiga.destroy();
  })().catch((e: unknown) => {
    // sem WebGL, rosto degenerado, foto que não decodifica: fica a foto parada
    console.warn("[cena] foto viva indisponível; fica a foto parada", e);
  });

  return {
    setMode(m) {
      estado.modo = m;
      atual.setMode(m);
    },
    wave: (ms) => atual.wave(ms),
    setLevelSource(fn) {
      estado.nivel = fn;
      atual.setLevelSource(fn);
    },
    setSimulatedTalk(on) {
      estado.simulado = on;
      atual.setSimulatedTalk(on);
    },
    setActive(on) {
      estado.ativo = on;
      atual.setActive(on);
    },
    // "camadas": 2 quando viva (foto + rosto), 1 com a foto parada
    layersReady: () => (viva ? 2 : atual.layersReady()),
    layersTotal: () => (viva ? 2 : 1),
    rasterMs: () => atual.rasterMs(),
    measureFps: (ms) => atual.measureFps(ms),
    mouthOpen: () => atual.mouthOpen(),
    destroy() {
      if (destruida) return;
      destruida = true;
      delete root.dataset.vivo;
      atual.destroy();
    },
  };
};
