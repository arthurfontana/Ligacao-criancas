/**
 * Cena de avatar 3D realista: cabeça e ombros em Gaussian splat (gerado pelo LAM a partir de uma foto),
 * desenhados no navegador com `@myned-ai/gsplat-flame-avatar-renderer`.
 *
 * A biblioteca (~250 KB min) só serve a quem usa avatar 3D e é carregada com `import()` dentro da função.
 * A boca segue o volume real da voz (ou a fala simulada), piscar e cabeça seguem o modo da cena.
 * Qualquer falha (sem WebGL2, zip ruim, demora) avisa por `opts.onFalha` uma única vez e a cena fica inerte.
 */
import type { GaussianSplatRenderer } from "@myned-ai/gsplat-flame-avatar-renderer";
import type { Avatar3DOptions, CreateAvatar3DScene, Scene, SceneMode } from "./api";
import { comAmbienteDeCriacao, temWebGL2 } from "./avatar3d/ambiente";
import {
  ACENO_PADRAO_MS,
  type Blendshapes,
  type Fases,
  type Pose,
  enquadrarBusto,
  envelopeAceno,
  misturarPose,
  montarExpressao,
  novoPiscar,
  passoPiscar,
  posturaDaCabeca,
  poseDoModo,
  rostoNeutro,
  vistaDoBusto,
} from "./avatar3d/expressao";
import { createLoop } from "./loop";
import { createMouthDriver } from "./mouth";

export {
  bocaParaBlendshapes,
  enquadrarBusto,
  jawDaBoca,
  montarExpressao,
  passoPiscar,
  poseDoModo,
  posturaDaCabeca,
} from "./avatar3d/expressao";

/** Tempo máximo para baixar e preparar o avatar. */
export const LIMITE_CARGA_MS = 30_000;
/** A tela do celular tem 3x de densidade; passar de 2x só gasta bateria num splat. */
const DPR_MAXIMO = 2;

type Camera = {
  isPerspectiveCamera?: boolean;
  setViewOffset(fullW: number, fullH: number, x: number, y: number, w: number, h: number): void;
};

/** Pedaços internos da biblioteca que usamos e o d.ts não declara. */
type RendererInterno = GaussianSplatRenderer & {
  _getOverridableBones?: () => Record<string, unknown> | null;
};

export const createAvatar3DScene: CreateAvatar3DScene = (root: HTMLElement, zipUrl: string, opts?: Avatar3DOptions): Scene => {
  const host = document.createElement("div");
  host.className = "pn-view pn-avatar3d";
  host.setAttribute("role", "img");
  host.setAttribute("aria-label", "Personagem na videochamada");
  // estilos inline: a cena funciona mesmo sem o scene.css carregado
  Object.assign(host.style, {
    position: "absolute",
    inset: "0",
    overflow: "hidden",
    userSelect: "none",
    touchAction: "none",
    background:
      "radial-gradient(ellipse 80% 60% at 50% 38%, #9a5530 0%, #5a2a17 52%, #2a120b 100%)",
  } satisfies Partial<CSSStyleDeclaration>);
  if (opts?.fundoUrl) {
    try {
      host.style.backgroundImage = `url("${opts.fundoUrl.replace(/"/g, "%22")}")`;
      host.style.backgroundSize = "cover";
      host.style.backgroundPosition = "center";
    } catch {
      /* fica o gradiente */
    }
  }
  // palco do avatar: a biblioteca mede este elemento e põe o canvas dentro dele
  const stage = document.createElement("div");
  Object.assign(stage.style, {
    position: "absolute",
    inset: "0",
    opacity: "0",
    transition: "opacity .6s ease",
  } satisfies Partial<CSSStyleDeclaration>);
  host.appendChild(stage);
  try {
    if (getComputedStyle(root).position === "static") root.style.position = "relative";
  } catch {
    /* sem estilo calculado: segue assim mesmo */
  }
  root.appendChild(host);

  let destroyed = false;
  let failed = false;
  let loaded = false;
  let rasterMs = 0;
  let visible = true;
  let libPausada = false;
  let renderer: RendererInterno | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let classeLib: { instance?: unknown } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const t0 = performance.now();

  // ---- estado da animação
  const mouth = createMouthDriver();
  let poseAlvo: Pose = poseDoModo("idle");
  let pose: Pose = poseDoModo("idle");
  const blink = novoPiscar(performance.now());
  const fases = [0, 0, 0, 0].map(() => Math.random() * Math.PI * 2) as unknown as Fases;
  let acenoIni = -1;
  let acenoDur = 0;
  let quadro: Blendshapes = rostoNeutro();
  let pescoco: [number, number, number] = [0, 0, 0];
  let osso: string | null | undefined;
  let tamanho = "";

  function enquadrar(): void {
    try {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      const cam = renderer?.viewer?.camera as unknown as Camera | undefined;
      if (!cam?.isPerspectiveCamera) return;
      const v = vistaDoBusto(enquadrarBusto(w / h));
      cam.setViewOffset(v.fullWidth, v.fullHeight, v.x, v.y, v.width, v.height);
      renderer?.viewer?.forceRenderNextFrame?.();
      tamanho = `${w}x${h}`;
    } catch {
      /* sem enquadramento especial: a câmera padrão ainda mostra o avatar */
    }
  }

  function frame(now: number, dt: number): void {
    const o = mouth.update(now, dt);
    pose = misturarPose(pose, poseAlvo, dt);
    const aceno = envelopeAceno(now, acenoIni, acenoDur);
    const tSeg = now / 1000;
    quadro = montarExpressao({ pose, abertura: o, piscar: passoPiscar(blink, now), tSeg, aceno });
    pescoco = posturaDaCabeca(pose, o, tSeg, aceno, fases);
    if (loaded && `${host.clientWidth}x${host.clientHeight}` !== tamanho) enquadrar();
  }

  function pausarLib(): void {
    try {
      const id = renderer?.viewer?.requestFrameId;
      if (id) cancelAnimationFrame(id);
      libPausada = true;
    } catch {
      /* sem pausa: só esconde */
    }
  }

  function retomarLib(): void {
    if (!libPausada || !renderer) return;
    libPausada = false;
    try {
      renderer.render();
    } catch {
      /* o laço da biblioteca tenta de novo no próximo ativar */
    }
  }

  const loop = createLoop(frame, (on) => {
    visible = on;
    host.style.visibility = on ? "visible" : "hidden";
    if (!renderer) return;
    if (on) retomarLib();
    else pausarLib();
  });

  /** Solta o renderizador: contexto WebGL, canvas, trabalhadores e o singleton da biblioteca. */
  function descartar(r: RendererInterno | null, cv: HTMLCanvasElement | null): void {
    if (!r) return;
    try {
      // libera o contexto de verdade (o navegador limita os contextos vivos)
      (r.viewer?.renderer as unknown as { forceContextLoss?: () => void } | undefined)?.forceContextLoss?.();
    } catch {
      /* segue */
    }
    try {
      r.dispose();
    } catch {
      /* já descartado */
    }
    try {
      // versões antigas da biblioteca guardam um singleton estático; zerar garante criar de novo
      if (classeLib) classeLib.instance = undefined;
    } catch {
      /* campo inexistente */
    }
    // o viewer remove o canvas por conta própria um instante depois: o canvas precisa continuar no palco
    try {
      if (cv && !cv.parentNode) stage.appendChild(cv);
    } catch {
      /* segue */
    }
  }

  function falhar(motivo: string): void {
    if (failed || destroyed) return;
    failed = true;
    if (timer) clearTimeout(timer);
    timer = null;
    loop.setActive(false);
    const r = renderer;
    const cv = canvas;
    renderer = null;
    canvas = null;
    loaded = false;
    descartar(r, cv);
    if (!r) {
      try {
        stage.replaceChildren(); // canvas órfão de uma criação que não terminou
      } catch {
        /* segue */
      }
    }
    stage.style.opacity = "0";
    try {
      opts?.onFalha?.(motivo);
    } catch {
      /* quem escuta não pode quebrar a cena */
    }
  }

  function resolverOsso(): string | null {
    if (osso !== undefined) return osso;
    const ossos = renderer?._getOverridableBones?.();
    if (!ossos) return null; // o esqueleto ainda não está pronto: tenta no próximo quadro
    osso = "neck" in ossos ? "neck" : "head" in ossos ? "head" : null;
    return osso;
  }

  // ---- carregamento
  if (!temWebGL2()) {
    queueMicrotask(() => falhar("Este aparelho não tem WebGL2"));
  } else {
    timer = setTimeout(() => falhar("O avatar 3D demorou demais para carregar"), LIMITE_CARGA_MS);
    void (async () => {
      try {
        const lib = await import("@myned-ai/gsplat-flame-avatar-renderer");
        if (destroyed || failed) return;
        classeLib = lib.GaussianSplatRenderer as unknown as { instance?: unknown };
        try {
          // silencia o registro interno (a falha chega pela exceção e vai para onFalha)
          (lib as unknown as { configureForProduction?: () => void }).configureForProduction?.();
        } catch {
          /* registro padrão */
        }
        const classe = lib.GaussianSplatRenderer as unknown as {
          create?: typeof lib.GaussianSplatRenderer.getInstance;
          getInstance: typeof lib.GaussianSplatRenderer.getInstance;
        };
        const criar = (classe.create ?? classe.getInstance).bind(classe);
        const r = (await comAmbienteDeCriacao(stage, zipUrl, (url) =>
          criar(stage as HTMLDivElement, url, {
            // sempre "Idle": nos outros estados a biblioteca troca o clipe do corpo e o busto balança inteiro
            getChatState: () => "Idle",
            getExpressionData: () => ({ ...quadro }),
            getNeckPose: () => {
              const b = resolverOsso();
              return b ? { [b]: pescoco } : null;
            },
          }),
        )) as RendererInterno;
        const cv = stage.querySelector("canvas");
        if (destroyed || failed) {
          descartar(r, cv);
          return;
        }
        renderer = r;
        canvas = cv;
        try {
          // densidade de pixels limitada: celulares de 3x ficam pesados à toa
          const dpr = Math.min(window.devicePixelRatio || 1, DPR_MAXIMO);
          const v = r.viewer as unknown as {
            devicePixelRatio: number;
            splatMesh?: { devicePixelRatio: number };
            renderer?: { setPixelRatio(n: number): void; setSize(w: number, h: number): void };
          };
          if (v.devicePixelRatio > dpr) {
            v.devicePixelRatio = dpr;
            if (v.splatMesh) v.splatMesh.devicePixelRatio = dpr;
            v.renderer?.setPixelRatio(dpr);
            v.renderer?.setSize(stage.offsetWidth, stage.offsetHeight);
          }
        } catch {
          /* fica na densidade padrão */
        }
        try {
          // sem a "varredura" de revelação progressiva: o nosso fade do palco já faz a entrada suave
          (r.viewer as unknown as { sceneRevealMode: number }).sceneRevealMode = 2; // SceneRevealMode.Instant
        } catch {
          /* fica a revelação padrão */
        }
        enquadrar();
        cv?.addEventListener("webglcontextlost", () => falhar("O contexto gráfico foi perdido"));
        loaded = true;
        rasterMs = Math.round(performance.now() - t0);
        if (timer) clearTimeout(timer);
        timer = null;
        if (!visible) pausarLib();
        void stage.offsetWidth; // reinicia a transição
        stage.style.opacity = "1";
      } catch (e) {
        falhar(motivoDe(e));
      }
    })();
  }

  return {
    setMode(m: SceneMode) {
      host.dataset.mode = m;
      poseAlvo = poseDoModo(m);
    },
    wave(ms = ACENO_PADRAO_MS) {
      acenoIni = performance.now();
      acenoDur = Number.isFinite(ms) && ms > 0 ? ms : ACENO_PADRAO_MS;
    },
    setLevelSource: (fn) => mouth.setSource(fn),
    setSimulatedTalk: (on) => mouth.setSimulated(on),
    setActive: (on) => loop.setActive(on),
    layersReady: () => (loaded ? 1 : 0),
    layersTotal: () => 1,
    rasterMs: () => rasterMs,
    measureFps: (ms) => loop.measureFps(ms),
    mouthOpen: () => mouth.open(),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (timer) clearTimeout(timer);
      timer = null;
      loop.destroy();
      const r = renderer;
      const cv = canvas;
      renderer = null;
      canvas = null;
      loaded = false;
      descartar(r, cv);
      host.remove();
    },
  };
};

/** Texto curto, em português, para o `onFalha`. */
function motivoDe(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return `Não foi possível carregar o avatar 3D: ${msg}`.slice(0, 300);
}
