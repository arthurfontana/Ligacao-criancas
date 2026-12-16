/**
 * Cena do Papai Noel: 13 camadas SVG rasterizadas uma vez em <canvas>, movimento só por
 * transform CSS e redesenho por quadro apenas dos canvas pequenos de olhos e boca.
 * Luzes, neve e lareira são CSS puro (ver src/components/scene/scene.css).
 */
import type { Scene, SceneMode } from "./api";
import { buildSprites, DEFS, LAYER_NAMES, type LayerName, type Sprite } from "./santa-art";
import { createLoop } from "./loop";
import { createMouthDriver } from "./mouth";
import { viewFor } from "./view";

const TAU = Math.PI * 2;
const S = Math.sin;
const R = (a: number, b: number) => a + Math.random() * (b - a);
/** Fator de suavizado independente da taxa de quadros (constante de tempo em ms). */
const ease = (dt: number, tau: number) => 1 - Math.exp(-dt / tau);

interface Dyn {
  c: HTMLCanvasElement;
  x: number;
  y: number;
  w: number;
  h: number;
  ctx: CanvasRenderingContext2D;
  sc: number;
}

const MARKUP = `
<div class="pn-world">
 <canvas data-s="bg"></canvas>
 <div class="pn-lay pn-fire" style="left:-380px;top:340px;width:520px;height:520px"></div>
 <div class="pn-lights"></div>
 <div class="pn-lay pn-snow" style="left:26px;top:82px;width:96px;height:124px"></div>
 <canvas data-s="chair"></canvas>
 <canvas data-s="body" class="pn-mv" data-m="body"></canvas>
 <div class="pn-lay pn-mv" data-m="head" style="left:0;top:0;width:0;height:0;transform-origin:200px 430px">
  <canvas data-s="headBack"></canvas>
  <canvas data-d="180,336,40,40" data-m="mouth"></canvas>
  <canvas data-s="beard" class="pn-mv" data-m="beard"></canvas>
  <canvas data-s="side"></canvas>
  <canvas data-s="stache" class="pn-mv" data-m="stache" style="transform-origin:80px 24px"></canvas>
  <canvas data-s="nose"></canvas>
  <canvas data-d="160,270,80,30" data-m="eyes"></canvas>
  <canvas data-s="specs"></canvas>
  <canvas data-s="brows" class="pn-mv" data-m="brows"></canvas>
  <canvas data-s="hat"></canvas>
  <canvas data-s="pom" class="pn-mv" data-m="pom" style="transform-origin:16px 4px"></canvas>
 </div>
 <canvas data-s="arm" class="pn-mv" data-m="arm" style="transform-origin:40px 260px;visibility:hidden"></canvas>
</div>
<div class="pn-vig"></div>`;

/** Luzes do pisca-pisca e flocos de neve da janela: só HTML + CSS, sem JavaScript por quadro. */
function buildLights(): { lights: string; snow: string } {
  const cols = ["#ff5a5a", "#ffd35a", "#5ad1ff", "#7dff8a", "#ff8af0"];
  let h = "";
  const L = (x: number, y: number, r: number, c: string) => {
    h += `<div class="pn-lay pn-bk" style="left:${(x - r).toFixed(1)}px;top:${(y - r).toFixed(1)}px;width:${2 * r}px;height:${2 * r}px;background:radial-gradient(circle,${c} 0%,${c}99 40%,${c}00 70%);animation-duration:${R(2.2, 4).toFixed(2)}s;animation-delay:-${R(0, 4).toFixed(2)}s"></div>`;
  };
  for (let i = 0; i < 40; i++) {
    const x = -480 + i * 38;
    L(x, 78 + 21 * Math.abs(S(((x + 100) / 400) * Math.PI)), 11, cols[i % 5]);
  }
  for (let i = 0; i < 22; i++) {
    const yy = R(20, 300);
    const w = 10 + yy * 0.37;
    L(470 + R(-w, w), 330 + yy, 10, cols[i % 5]);
  }
  let f = "";
  for (let i = 0; i < 22; i++) {
    const r = R(2.5, 5);
    f += `<i class="pn-fl" style="left:${R(0, 92).toFixed(1)}px;width:${r.toFixed(1)}px;height:${r.toFixed(1)}px;animation-duration:${R(4, 8).toFixed(2)}s;animation-delay:-${R(0, 8).toFixed(2)}s"></i>`;
  }
  return { lights: h, snow: f };
}

/** Olho: elipse branca, íris com brilho, pálpebra e linha da pálpebra (k = 1 aberto, ~0,07 fechado). */
function drawEye(ctx: CanvasRenderingContext2D, cx: number, k: number, lx: number, ly: number, lid: Path2D, line: Path2D) {
  ctx.save();
  ctx.translate(0, 286);
  ctx.scale(1, k);
  ctx.translate(0, -286);
  ctx.beginPath();
  ctx.ellipse(cx, 286, 11, 9, 0, 0, TAU);
  ctx.fillStyle = "#fff";
  ctx.fill();
  ctx.save();
  ctx.clip();
  const ix = cx + lx;
  const iy = 286 + ly;
  const g = ctx.createRadialGradient(ix - 2, iy - 2, 0, ix, iy, 6);
  g.addColorStop(0, "#7fb2e0");
  g.addColorStop(1, "#2f5f93");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(ix, iy, 6, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "#0d1a26";
  ctx.beginPath();
  ctx.arc(ix, iy, 3, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(ix + 2, iy - 2, 1.6, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = "#efb291";
  ctx.fill(lid);
  ctx.strokeStyle = "#b9765c";
  ctx.lineWidth = 1.3;
  ctx.stroke(line);
  ctx.restore();
}

/** Rasteriza uma camada SVG na escala pedida (limitada a 4096 px por lado). */
function rasterize(sp: Sprite, sc: number): Promise<HTMLCanvasElement> {
  const [x, y, w, h] = sp.b;
  let W = Math.ceil(w * sc);
  let H = Math.ceil(h * sc);
  const cap = 4096;
  if (W > cap || H > cap) {
    const f = cap / Math.max(W, H);
    W = Math.floor(W * f);
    H = Math.floor(H * f);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${x} ${y} ${w} ${h}" preserveAspectRatio="none">${DEFS}${sp.s}</svg>`;
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = W;
        c.height = H;
        c.getContext("2d")!.drawImage(img, 0, 0, W, H);
        res(c);
      } catch (e) {
        rej(e);
      }
    };
    img.onerror = () => rej(new Error("imagem da camada não carregou"));
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  });
}

export function createSantaScene(root: HTMLElement): Scene {
  const sprites = buildSprites();
  const host = document.createElement("div");
  host.className = "pn-view";
  host.setAttribute("role", "img");
  host.setAttribute("aria-label", "Papai Noel na videochamada");
  host.innerHTML = MARKUP;
  try {
    // a cena é posicionada em relação ao root (não à janela); várias instâncias convivem
    if (getComputedStyle(root).position === "static") root.style.position = "relative";
  } catch {
    /* sem estilo calculado: segue assim mesmo */
  }
  root.appendChild(host);

  const q = <T extends HTMLElement>(sel: string) => host.querySelector(sel) as T;
  const world = q<HTMLDivElement>(".pn-world");
  const { lights, snow } = buildLights();
  q(".pn-lights").innerHTML = lights;
  q(".pn-snow").innerHTML = snow;

  const layers = {} as Record<LayerName, HTMLCanvasElement>;
  for (const name of LAYER_NAMES) {
    const c = q<HTMLCanvasElement>(`canvas[data-s="${name}"]`);
    const b = sprites[name].b;
    Object.assign(c.style, { left: b[0] + "px", top: b[1] + "px", width: b[2] + "px", height: b[3] + "px" });
    layers[name] = c;
  }
  const mk = (m: string): Dyn => {
    const c = q<HTMLCanvasElement>(`canvas[data-m="${m}"]`);
    const [x, y, w, h] = c.dataset.d!.split(",").map(Number);
    Object.assign(c.style, { left: x + "px", top: y + "px", width: w + "px", height: h + "px" });
    return { c, x, y, w, h, ctx: c.getContext("2d")!, sc: 1 };
  };
  const mouthC = mk("mouth");
  const eyesC = mk("eyes");
  const headEl = q<HTMLDivElement>('[data-m="head"]');

  const lidL = new Path2D("M164 287 C164 272 188 272 188 287 C184 280 168 280 164 287 Z");
  const lidLl = new Path2D("M164 287 C168 280 184 280 188 287");
  const lidR = new Path2D("M212 287 C212 272 236 272 236 287 C232 280 216 280 212 287 Z");
  const lidRl = new Path2D("M212 287 C216 280 232 280 236 287");

  // ---------- estado ----------
  let destroyed = false;
  let ready = false;
  let nReady = 0;
  let rasterMs = 0;
  let rastGen = 0;
  let sprK = 0;
  let cssK = 1;
  let boxW = 0;
  let boxH = 0;
  let mode: SceneMode = "idle";
  let simulated = false;
  let reduced = false;
  let rzTimer: ReturnType<typeof setTimeout> | undefined;
  let waveTimer: ReturnType<typeof setTimeout> | undefined;
  const A = { think: 0, listen: 0, arm: 0, tArm: 0, look: [0, 0], tLook: [0, 0], nextLook: 0, nextBlink: 1500, blinkAt: -1 };
  let lastEye = "";
  let lastMouth = -1;
  const mouth = createMouthDriver();
  const tcache = new WeakMap<HTMLElement, string>();
  const st = (el: HTMLElement, v: string) => {
    if (tcache.get(el) !== v) {
      tcache.set(el, v);
      el.style.transform = v;
    }
  };
  const f2 = (n: number) => n.toFixed(2);

  // ---------- pré-renderização ----------
  async function rasterAll(k: number) {
    const my = ++rastGen;
    sprK = k; // escala-alvo (já em andamento), para o ResizeObserver não disparar de novo
    const out: Partial<Record<LayerName, HTMLCanvasElement>> = {};
    let n = 0;
    const t0 = performance.now();
    for (const name of LAYER_NAMES) {
      const sp = sprites[name];
      try {
        out[name] = await rasterize(sp, sp.low ? Math.min(sp.low, k) : k * 1.05);
        n++;
      } catch (e) {
        console.warn(`[cena] camada ${name} falhou:`, e);
      }
      if (my !== rastGen || destroyed) return;
    }
    // só troca os bitmaps no fim, para a cena nunca aparecer pela metade ao redimensionar
    for (const name of LAYER_NAMES) {
      const c = layers[name];
      const o = out[name];
      if (!o) continue;
      c.width = o.width;
      c.height = o.height;
      c.getContext("2d")!.drawImage(o, 0, 0);
    }
    for (const d of [mouthC, eyesC]) {
      d.sc = k * 1.05;
      d.c.width = Math.ceil(d.w * d.sc);
      d.c.height = Math.ceil(d.h * d.sc);
    }
    lastEye = "";
    lastMouth = -1;
    nReady = n;
    ready = n > 0;
    rasterMs = Math.round(performance.now() - t0);
  }

  function measure() {
    boxW = root.clientWidth;
    boxH = root.clientHeight;
    if (!boxW || !boxH) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const v = viewFor(boxW / boxH);
    cssK = Math.max(boxW / v.W, boxH / v.H);
    const K = cssK * dpr;
    if (!sprK || Math.abs(K / sprK - 1) > 0.12) void rasterAll(K);
  }
  function scheduleMeasure() {
    clearTimeout(rzTimer);
    rzTimer = setTimeout(measure, 150);
  }

  let ro: ResizeObserver | null = null;
  try {
    ro = new ResizeObserver(() => {
      if (!sprK) measure(); // primeira medida sem esperar
      else scheduleMeasure();
    });
    ro.observe(root);
  } catch {
    window.addEventListener("resize", scheduleMeasure);
  }
  measure();

  // ---------- movimento reduzido ----------
  let mql: MediaQueryList | null = null;
  const onMotion = () => {
    reduced = !!mql?.matches;
  };
  try {
    mql = window.matchMedia("(prefers-reduced-motion: reduce)");
    reduced = mql.matches;
    mql.addEventListener("change", onMotion);
  } catch {
    mql = null;
  }

  // ---------- quadro ----------
  function draw(now: number, dt: number) {
    const t = now / 1000;
    const s = A;
    // câmera na mão (desligada com movimento reduzido)
    const z = reduced ? 1.012 : 1.012 + S(t * 0.11) * 0.008;
    const dx = reduced ? 0 : S(t * 0.31) * 3 + S(t * 0.73) * 1.4;
    const dy = reduced ? 0 : S(t * 0.27 + 1) * 2.4;
    const k = cssK * z;
    if (boxW) st(world, `matrix(${k.toFixed(5)},0,0,${k.toFixed(5)},${f2(boxW / 2 + (dx - 200) * k)},${f2(boxH / 2 + (dy - 390) * k)})`);
    if (!ready) return;

    const talk = mode === "falando" || simulated;
    s.think += ((mode === "pensando" ? 1 : 0) - s.think) * ease(dt, 320);
    s.listen += ((mode === "ouvindo" ? 1 : 0) - s.listen) * ease(dt, 320);

    const br = S(t * 1.35);
    st(layers.body, `translateY(${f2(br * 1.6)}px)`);
    const rot = S(t * 0.5) * 2 + S(t * 1.3) * 0.6 + (talk ? S(t * 3.1) * 1.7 : 0) + s.think * 5 - s.listen * 3.2;
    const nod = talk ? Math.abs(S(t * 2.6)) * 2.2 : 0;
    st(headEl, `translate(${f2(S(t * 0.4) * 2 + s.listen * 2.5)}px,${f2(br * 2.2 + nod - s.think * 2 + s.listen * 1.2)}px) rotate(${f2(rot)}deg)`);

    // olhar
    if (now > A.nextLook) {
      A.tLook =
        mode === "pensando" ? [3.5, -3.5] : mode === "ouvindo" ? [R(-0.8, 0.8), R(-0.3, 0.8)] : talk && Math.random() < 0.65 ? [R(-1, 1), R(-0.5, 1)] : [R(-4, 4), R(-2, 2)];
      A.nextLook = now + R(900, 3200);
    }
    const lk = ease(dt, 80);
    s.look[0] += (s.tLook[0] - s.look[0]) * lk;
    s.look[1] += (s.tLook[1] - s.look[1]) * lk;
    // piscar (continua com movimento reduzido)
    if (now > s.nextBlink) {
      s.blinkAt = now;
      s.nextBlink = now + (Math.random() < 0.2 ? 220 : R(2400, 5600));
    }
    const bp = (now - s.blinkAt) / 170;
    const bk = bp >= 0 && bp < 1 ? 1 - S(Math.PI * bp) * 0.93 : 1;
    const ek = `${f2(bk)}|${s.look[0].toFixed(1)}|${s.look[1].toFixed(1)}`;
    if (ek !== lastEye) {
      lastEye = ek;
      const d = eyesC;
      const x = d.ctx;
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.clearRect(0, 0, d.c.width, d.c.height);
      x.setTransform(d.sc, 0, 0, d.sc, -d.x * d.sc, -d.y * d.sc);
      drawEye(x, 176, bk, s.look[0], s.look[1], lidL, lidLl);
      drawEye(x, 224, bk, s.look[0], s.look[1], lidR, lidRl);
    }

    // boca: volume real da voz (ou sílabas simuladas)
    const o = mouth.update(now, dt);
    if (Math.abs(o - lastMouth) > 0.004) {
      lastMouth = o;
      const d = mouthC;
      const x = d.ctx;
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.clearRect(0, 0, d.c.width, d.c.height);
      x.setTransform(d.sc, 0, 0, d.sc, -d.x * d.sc, -d.y * d.sc);
      x.fillStyle = "#4a1519";
      x.beginPath();
      x.ellipse(200, 354 + o * 3, 14, 2.6 + o * 11, 0, 0, TAU);
      x.fill();
      if (o > 0.15) {
        x.save();
        x.clip();
        x.fillStyle = "#c9545a";
        x.beginPath();
        x.ellipse(200, 356 + o * 12, 9, 2 + o * 4, 0, 0, TAU);
        x.fill();
        if (o > 0.3) {
          x.fillStyle = "#fff";
          x.fillRect(190, 351.9 - 8 * o, 20, 2.6);
        }
        x.restore();
      }
    }
    st(layers.beard, `translateY(${f2(o * 6)}px)`);
    st(layers.stache, `translateY(${f2(-o * 1.2)}px) scaleX(${(1 + o * 0.03).toFixed(4)})`);
    st(layers.brows, `translateY(${f2(-(talk ? o * 1.8 : 0) - s.think * 2.5 - s.listen * 0.6)}px)`);
    st(layers.pom, `rotate(${f2(S(t * 1.1) * 7 + rot * 1.5)}deg)`);

    // aceno
    s.arm += (s.tArm - s.arm) * ease(dt, 230);
    const armOn = s.arm > 0.005;
    const wasOn = layers.arm.style.visibility === "visible";
    if (armOn !== wasOn) layers.arm.style.visibility = armOn ? "visible" : "hidden";
    if (armOn) st(layers.arm, `translate(${f2((1 - s.arm) * 30)}px,${f2((1 - s.arm) * 340)}px) rotate(${f2(S(t * 7) * 13 * s.arm)}deg)`);
  }

  const loop = createLoop(draw, (on) => {
    host.style.visibility = on ? "visible" : "hidden";
  });

  return {
    setMode(m) {
      mode = m;
      A.nextLook = 0; // troca o alvo do olhar na hora
    },
    wave(ms) {
      A.tArm = 1;
      clearTimeout(waveTimer);
      waveTimer = setTimeout(() => {
        A.tArm = 0;
      }, ms ?? 2600);
    },
    setLevelSource: (fn) => mouth.setSource(fn),
    setSimulatedTalk(on) {
      simulated = on;
      mouth.setSimulated(on);
    },
    setActive: (on) => loop.setActive(on),
    layersReady: () => nReady,
    layersTotal: () => LAYER_NAMES.length,
    rasterMs: () => rasterMs,
    measureFps: (ms) => loop.measureFps(ms),
    mouthOpen: () => mouth.open(),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      rastGen++;
      loop.destroy();
      clearTimeout(rzTimer);
      clearTimeout(waveTimer);
      ro?.disconnect();
      window.removeEventListener("resize", scheduleMeasure);
      mql?.removeEventListener("change", onMotion);
      host.remove();
    },
  };
}
