/**
 * Foto viva, parte pura (sem DOM): monta a malha de triângulos sobre a foto a partir do rosto detectado e
 * calcula, quadro a quadro, para onde cada ponto vai (boca, piscar, sobrancelhas, sorriso, cabeça, respiração).
 *
 * - Rosto: os 468 pontos do MediaPipe com a topologia da malha canônica (topologia.ts), sem o "miolo" da boca.
 * - Em volta: três anéis que acompanham o rosto (cabelo, orelhas, barba, pescoço) e uma grade solta até as bordas
 *   da foto, que fica parada (o fundo não mexe). Triangulação de Delaunay só nessa parte de fora.
 * - Cada movimento é um "campo" de deslocamento por ponto, calculado uma vez no repouso; no quadro só se somam
 *   os campos pesados pela pose, mais a rotação da cabeça em 3D (pontos do rosto têm profundidade).
 */
import Delaunator from "delaunator";
import type { Rosto } from "@/lib/rosto/tipos";
import { TRIANGULOS_ROSTO } from "./topologia";

export const PONTOS_ROSTO = 468;

// Índices do MediaPipe Face Mesh.
export const OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93,
  234, 127, 162, 21, 54, 103, 67, 109,
];
export const LABIO_INT_CIMA = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308];
export const LABIO_INT_BAIXO = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308];
export const LABIO_EXT_CIMA = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291];
export const LABIO_EXT_BAIXO = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291];
export const OLHO_DIR_CIMA = [33, 246, 161, 160, 159, 158, 157, 173, 133];
export const OLHO_DIR_BAIXO = [33, 7, 163, 144, 145, 153, 154, 155, 133];
export const OLHO_ESQ_CIMA = [263, 466, 388, 387, 386, 385, 384, 398, 362];
export const OLHO_ESQ_BAIXO = [263, 249, 390, 373, 374, 380, 381, 382, 362];
export const SOBRANCELHAS = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46, 300, 293, 334, 296, 336, 285, 295, 282, 283, 276];
const QUEIXO = 152;
const CANTOS_BOCA = [61, 291, 78, 308];

/** Anéis em volta do rosto: escala radial a partir do centro do oval e quanto cada um acompanha a cabeça. */
const ANEIS = [
  { s: 1.16, cabeca: 0.9 },
  { s: 1.42, cabeca: 0.5 },
  { s: 1.85, cabeca: 0.15 },
];
/** Grade das partes paradas da foto (colunas × linhas), incluindo as bordas. */
const GRADE = { c: 9, l: 13 };

export type Pose = {
  /** Abertura da boca 0..1. */
  boca: number;
  /** Piscar 0..1 (1 = fechado), por olho. */
  piscarDir: number;
  piscarEsq: number;
  /** Sobrancelhas erguidas 0..1. */
  sobrancelha: number;
  /** Sorriso 0..1. */
  sorriso: number;
  /** Rotação da cabeça em radianos (pequena). */
  guinada: number;
  arfagem: number;
  rolagem: number;
  /** Respiração 0..1 (ombros sobem). */
  respiracao: number;
};

export const POSE_REPOUSO: Pose = { boca: 0, piscarDir: 0, piscarEsq: 0, sobrancelha: 0, sorriso: 0, guinada: 0, arfagem: 0, rolagem: 0, respiracao: 0 };

export type Malha = {
  /** Número de vértices. */
  n: number;
  /** Posição de repouso (px da foto), 2 por vértice. */
  repouso: Float32Array;
  /** Coordenada de textura (0..1), 2 por vértice. */
  uv: Float32Array;
  /** Profundidade (px), 1 por vértice. */
  z: Float32Array;
  /** Triângulos da foto. */
  tri: Uint16Array;
  /** Campos de deslocamento em px com o parâmetro = 1 (2 por vértice). */
  campoBoca: Float32Array;
  campoPiscarDir: Float32Array;
  campoPiscarEsq: Float32Array;
  campoSobrancelha: Float32Array;
  campoSorriso: Float32Array;
  campoRespiracao: Float32Array;
  /** Quanto cada vértice acompanha a rotação da cabeça (0..1). */
  pesoCabeca: Float32Array;
  /** Centro de rotação da cabeça (px; z na escala de x). */
  pivo: [number, number, number];
  /** Contorno de dentro dos lábios, em volta (para desenhar o fundo da boca), e o "v" de cada ponto (0 = lábio de cima). */
  anelBoca: Uint16Array;
  anelBocaV: Float32Array;
  /** Distância entre os olhos (px): a régua do rosto. */
  D: number;
  /** Caixa do rosto (oval) em px: [x0, y0, x1, y1]. */
  caixa: [number, number, number, number];
  /** Centro dos olhos (px), para enquadrar. */
  olhos: [number, number];
  w: number;
  h: number;
};

// ---------- utilidades ----------

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function pontoNoPoligono(x: number, y: number, poli: [number, number][]): boolean {
  let dentro = false;
  for (let i = 0, j = poli.length - 1; i < poli.length; j = i++) {
    const [xi, yi] = poli[i];
    const [xj, yj] = poli[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

/** Interpola y numa polilinha (pontos ordenados por x) em coordenadas locais. */
function yNaLinha(linha: [number, number][], x: number): number {
  if (x <= linha[0][0]) return linha[0][1];
  for (let i = 1; i < linha.length; i++) {
    const [x1, y1] = linha[i];
    if (x <= x1) {
      const [x0, y0] = linha[i - 1];
      const t = x1 === x0 ? 0 : (x - x0) / (x1 - x0);
      return y0 + (y1 - y0) * t;
    }
  }
  return linha[linha.length - 1][1];
}

let cacheTri: Uint16Array | null = null;
function triangulosRosto(): Uint16Array {
  if (!cacheTri) cacheTri = Uint16Array.from(TRIANGULOS_ROSTO.split(",").map(Number));
  return cacheTri;
}

// ---------- montagem ----------

/** Monta a malha da foto. Lança Error se o rosto for degenerado (olhos sobrepostos, fora da foto). */
export function construirMalha(rosto: Rosto): Malha {
  const { w, h, pts } = rosto;
  const P = (i: number): [number, number, number] => [pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]];
  const media = (idx: number[]) => {
    let x = 0;
    let y = 0;
    let z = 0;
    for (const i of idx) {
      x += pts[i * 3];
      y += pts[i * 3 + 1];
      z += pts[i * 3 + 2];
    }
    return [x / idx.length, y / idx.length, z / idx.length] as [number, number, number];
  };

  // referencial do rosto: ex do olho direito (na foto, à esquerda) para o esquerdo; ey para baixo
  const olhoD = media([33, 133]);
  const olhoE = media([263, 362]);
  const dx = olhoE[0] - olhoD[0];
  const dy = olhoE[1] - olhoD[1];
  const D = Math.hypot(dx, dy);
  if (!(D > 4)) throw new Error("rosto pequeno demais");
  const ex: [number, number] = [dx / D, dy / D];
  const ey: [number, number] = [-ex[1], ex[0]];
  const origem = media([13, 14]); // centro da boca
  const loc = (x: number, y: number): [number, number] => {
    const rx = x - origem[0];
    const ry = y - origem[1];
    return [rx * ex[0] + ry * ex[1], rx * ey[0] + ry * ey[1]];
  };

  // ---- vértices: rosto + anéis + grade ----
  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  const cab: number[] = [];
  for (let i = 0; i < PONTOS_ROSTO; i++) {
    const [x, y, z] = P(i);
    xs.push(x);
    ys.push(y);
    zs.push(z);
    cab.push(1);
  }
  const ovalPts = OVAL.map((i) => P(i));
  const centroOval = media(OVAL);
  const zOval = centroOval[2];
  const poliOval: [number, number][] = ovalPts.map(([x, y]) => [x, y]);
  const caixa: [number, number, number, number] = [
    Math.min(...ovalPts.map((p) => p[0])),
    Math.min(...ovalPts.map((p) => p[1])),
    Math.max(...ovalPts.map((p) => p[0])),
    Math.max(...ovalPts.map((p) => p[1])),
  ];
  const minDist = D * 0.18;
  const perto = (x: number, y: number, dmin: number) => {
    // os pontos de fora são poucos (~250): busca direta é suficiente
    for (let k = PONTOS_ROSTO; k < xs.length; k++) if (Math.hypot(xs[k] - x, ys[k] - y) < dmin) return true;
    return false;
  };
  const dentroFoto = (x: number, y: number) => x > 1 && y > 1 && x < w - 1 && y < h - 1;

  for (const anel of ANEIS) {
    for (const [ox, oy, oz] of ovalPts) {
      const x = centroOval[0] + (ox - centroOval[0]) * anel.s;
      const y = centroOval[1] + (oy - centroOval[1]) * anel.s;
      if (!dentroFoto(x, y) || perto(x, y, minDist)) continue;
      xs.push(x);
      ys.push(y);
      zs.push(oz + (anel.s - 1) * D * 0.35);
      cab.push(anel.cabeca);
    }
  }
  // limite do último anel: a grade só entra fora dele
  const sFora = ANEIS[ANEIS.length - 1].s + 0.12;
  const poliFora: [number, number][] = ovalPts.map(([ox, oy]) => [
    centroOval[0] + (ox - centroOval[0]) * sFora,
    centroOval[1] + (oy - centroOval[1]) * sFora,
  ]);
  for (let li = 0; li < GRADE.l; li++) {
    for (let ci = 0; ci < GRADE.c; ci++) {
      const x = (ci / (GRADE.c - 1)) * w;
      const y = (li / (GRADE.l - 1)) * h;
      const borda = li === 0 || ci === 0 || li === GRADE.l - 1 || ci === GRADE.c - 1;
      if (!borda && (pontoNoPoligono(x, y, poliFora) || perto(x, y, minDist * 1.5))) continue;
      xs.push(x);
      ys.push(y);
      zs.push(zOval + D);
      cab.push(0);
    }
  }
  const n = xs.length;
  if (n > 65000) throw new Error("malha grande demais");

  // ---- triângulos: rosto (topologia fixa) + parte de fora (Delaunay sem o que cai dentro do oval) ----
  const triRosto = triangulosRosto();
  const foraIdx: number[] = [...OVAL];
  for (let k = PONTOS_ROSTO; k < n; k++) foraIdx.push(k);
  const coords = new Float64Array(foraIdx.length * 2);
  foraIdx.forEach((k, i) => {
    coords[i * 2] = xs[k];
    coords[i * 2 + 1] = ys[k];
  });
  const del = new Delaunator(coords);
  const triFora: number[] = [];
  for (let t = 0; t < del.triangles.length; t += 3) {
    const a = foraIdx[del.triangles[t]];
    const b = foraIdx[del.triangles[t + 1]];
    const c = foraIdx[del.triangles[t + 2]];
    const cx = (xs[a] + xs[b] + xs[c]) / 3;
    const cy = (ys[a] + ys[b] + ys[c]) / 3;
    if (pontoNoPoligono(cx, cy, poliOval)) continue; // o rosto já cobre
    triFora.push(a, b, c);
  }
  const tri = new Uint16Array(triRosto.length + triFora.length);
  tri.set(triRosto, 0);
  tri.set(triFora, triRosto.length);

  const repouso = new Float32Array(n * 2);
  const uv = new Float32Array(n * 2);
  const z = new Float32Array(n);
  const pesoCabeca = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    repouso[k * 2] = xs[k];
    repouso[k * 2 + 1] = ys[k];
    uv[k * 2] = xs[k] / w;
    uv[k * 2 + 1] = ys[k] / h;
    z[k] = zs[k];
    pesoCabeca[k] = cab[k];
  }

  // ---- campos de deslocamento ----
  const L = xs.map((x, k) => loc(x, ys[k])); // (lx, ly) em relação ao centro da boca
  const vec = (k: number, a: number, b: number, campo: Float32Array) => {
    // (a, b) no referencial do rosto → px da foto
    campo[k * 2] += a * ex[0] + b * ey[0];
    campo[k * 2 + 1] += a * ex[1] + b * ey[1];
  };

  // boca: o queixo desce como um bloco; bochechas acompanham um pouco; barba e pescoço vão perdendo força
  const campoBoca = new Float32Array(n * 2);
  const lyQueixo = loc(xs[QUEIXO], ys[QUEIXO])[1];
  const baixo = new Set([...LABIO_EXT_BAIXO, ...LABIO_INT_BAIXO]);
  const cima = new Set([...LABIO_EXT_CIMA, ...LABIO_INT_CIMA]);
  const intCima = new Set(LABIO_INT_CIMA);
  // o "corpo" de cada lábio (entre a linha de fora e a de dentro) anda junto com as bordas
  const poli = (fora: number[], dentro: number[]) => [...fora, ...[...dentro].reverse()].map((i) => L[i]);
  const poliBaixo = poli(LABIO_EXT_BAIXO, LABIO_INT_BAIXO);
  const poliCima = poli(LABIO_EXT_CIMA, LABIO_INT_CIMA);
  const linha = (idx: number[]) => idx.map((i) => L[i]).sort((a, b) => a[0] - b[0]);
  const linhaExtCima = linha(LABIO_EXT_CIMA);
  const linhaIntCima = linha(LABIO_INT_CIMA);
  const ABRE = D * 0.22;
  // distância do centro ao canto de dentro: o lábio de baixo afina até o canto (boca em forma de lente, sem quinas)
  const cantoInt = Math.max(1, (Math.abs(L[78][0]) + Math.abs(L[308][0])) / 2);
  // meia largura da boca (dos cantos ao centro): a abertura é maior no meio que nos cantos
  const meiaBoca = Math.max(1, (Math.abs(L[61][0]) + Math.abs(L[291][0])) / 2);
  for (let k = 0; k < n; k++) {
    const [lx, ly] = L[k];
    const meio = Math.cos((Math.min(1, Math.abs(lx) / meiaBoca) * Math.PI) / 2); // 1 no centro, 0 nos cantos
    // perfil do queixo: lábio de baixo e a pele logo abaixo dele descem juntos (senão a malha dobra)
    const perfil = 0.8 + 0.2 * Math.cos((Math.min(1, Math.abs(lx) / (1.3 * meiaBoca)) * Math.PI) / 2);
    let peso: number;
    if (CANTOS_BOCA.includes(k)) peso = 0.4;
    else if (baixo.has(k) || pontoNoPoligono(lx, ly, poliBaixo)) {
      const t = Math.min(1, Math.abs(lx) / cantoInt);
      peso = 0.4 + (perfil - 0.4) * (1 - t ** 2.5);
    }
    else if (cima.has(k)) peso = (intCima.has(k) ? -0.12 : -0.05) * meio;
    else if (pontoNoPoligono(lx, ly, poliCima)) {
      // entre a linha de fora (-0.05) e a de dentro (-0.12), conforme a altura: sem triângulos finos virando
      const yFora = yNaLinha(linhaExtCima, lx);
      const yDentro = yNaLinha(linhaIntCima, lx);
      const t = yDentro > yFora ? Math.min(1, Math.max(0, (ly - yFora) / (yDentro - yFora))) : 1;
      peso = (-0.05 - 0.07 * t) * meio;
    }
    else {
      peso = smooth(-0.06 * D, 0.14 * D, ly) * perfil * (1 - smooth(0.55 * D, 1.25 * D, Math.abs(lx)));
      if (k >= PONTOS_ROSTO && ly > lyQueixo) peso *= Math.exp(-(ly - lyQueixo) / (1.1 * D));
    }
    if (k >= PONTOS_ROSTO && pesoCabeca[k] === 0) peso *= 0.5; // grade solta: pouco
    if (peso !== 0) vec(k, -peso * 0.05 * lx, peso * ABRE, campoBoca);
  }

  // piscar: a pálpebra de cima desce até a de baixo; o olho "some" entre as duas e a pele de cima estica
  const campoOlho = (cimaIdx: number[], baixoIdx: number[]) => {
    const campo = new Float32Array(n * 2);
    const sup = cimaIdx.map((i) => L[i]).sort((a, b) => a[0] - b[0]);
    const inf = baixoIdx.map((i) => L[i]).sort((a, b) => a[0] - b[0]);
    const x0 = Math.min(sup[0][0], inf[0][0]);
    const x1 = Math.max(sup[sup.length - 1][0], inf[inf.length - 1][0]);
    const larg = Math.max(1, x1 - x0);
    const meio = (x0 + x1) / 2;
    const setCima = new Set(cimaIdx);
    const setBaixo = new Set(baixoIdx);
    for (let k = 0; k < n; k++) {
      const [lx, ly] = L[k];
      if (Math.abs(lx - meio) > larg) continue;
      const xc = Math.min(x1, Math.max(x0, lx));
      const u = yNaLinha(sup, xc);
      const l = yNaLinha(inf, xc);
      const g = Math.max(0, l - u);
      if (g <= 0) continue;
      // onde as pálpebras se encontram: perto da de baixo no meio, no meio do caminho junto aos cantos
      const ponta = smooth(0, 0.3, Math.min(xc - x0, x1 - xc) / larg);
      const fecha = u + (0.5 + 0.38 * ponta) * g;
      const lateral = lx < x0 || lx > x1 ? Math.exp(-(((lx < x0 ? x0 - lx : lx - x1) / (0.14 * larg)) ** 2)) : 1;
      let d = 0;
      if (setCima.has(k) && !setBaixo.has(k)) d = fecha - u;
      else if (setBaixo.has(k) && !setCima.has(k)) d = fecha - l;
      else if (ly > u && ly < l) d = fecha - ly;
      else if (ly <= u) d = (fecha - u) * Math.exp(-(((u - ly) / (0.34 * larg)) ** 2));
      else d = (fecha - l) * Math.exp(-(((ly - l) / (0.22 * larg)) ** 2));
      d *= lateral;
      if (Math.abs(d) > 0.01) vec(k, 0, d, campo);
    }
    return campo;
  };
  const campoPiscarDir = campoOlho(OLHO_DIR_CIMA, OLHO_DIR_BAIXO);
  const campoPiscarEsq = campoOlho(OLHO_ESQ_CIMA, OLHO_ESQ_BAIXO);

  // sobrancelhas: sobem; a testa acompanha um pouco; nada abaixo da linha dos olhos
  const campoSobrancelha = new Float32Array(n * 2);
  const sobr = SOBRANCELHAS.map((i) => L[i]);
  const lySobr = sobr.reduce((a, p) => a + p[1], 0) / sobr.length;
  const lyOlhos = (loc(olhoD[0], olhoD[1])[1] + loc(olhoE[0], olhoE[1])[1]) / 2;
  for (let k = 0; k < n; k++) {
    const [lx, ly] = L[k];
    let dmin = Infinity;
    for (const [sx, sy] of sobr) dmin = Math.min(dmin, Math.hypot(lx - sx, ly - sy));
    let peso = Math.exp(-((dmin / (0.3 * D)) ** 2));
    // abaixo das sobrancelhas o efeito some até a linha dos olhos
    if (ly > lySobr) peso *= 1 - smooth(lySobr, lyOlhos - 0.05 * D, ly);
    if (peso > 0.01) vec(k, 0, -peso * 0.075 * D, campoSobrancelha);
  }

  // sorriso: cantos da boca para fora e para cima; bochechas sobem de leve
  const campoSorriso = new Float32Array(n * 2);
  const cantos = [61, 291].map((i) => L[i]);
  for (let k = 0; k < n; k++) {
    const [lx, ly] = L[k];
    for (const [cx, cy] of cantos) {
      const dd = Math.hypot(lx - cx, ly - cy);
      const peso = Math.exp(-((dd / (0.32 * D)) ** 2));
      if (peso < 0.01) continue;
      vec(k, Math.sign(cx) * peso * 0.07 * D, -peso * 0.05 * D, campoSorriso);
    }
    // bochechas: um pouco abaixo dos olhos, para os lados
    for (const s of [-1, 1]) {
      const dd = Math.hypot(lx - s * 0.55 * D, ly - (lyOlhos + 0.45 * D));
      const peso = Math.exp(-((dd / (0.35 * D)) ** 2));
      if (peso > 0.01) vec(k, 0, -peso * 0.035 * D, campoSorriso);
    }
  }

  // respiração: o tronco (bem abaixo do queixo) sobe um pouquinho
  const campoRespiracao = new Float32Array(n * 2);
  for (let k = PONTOS_ROSTO; k < n; k++) {
    const ly = L[k][1] - lyQueixo;
    const peso = smooth(0.35 * D, 1.4 * D, ly) * (ys[k] < h - 1 ? 1 : 0.6);
    if (peso > 0.01) vec(k, 0, -peso * 0.035 * D, campoRespiracao);
  }

  // contorno de dentro da boca (cima de 78 a 308, baixo de volta), para o fundo escuro
  const anel = [...LABIO_INT_CIMA, ...LABIO_INT_BAIXO.slice(1, -1).reverse()];
  const anelV = anel.map((i) => (i === 78 || i === 308 ? 0.5 : intCima.has(i) ? 0 : 1));

  return {
    n,
    repouso,
    uv,
    z,
    tri,
    campoBoca,
    campoPiscarDir,
    campoPiscarEsq,
    campoSobrancelha,
    campoSorriso,
    campoRespiracao,
    pesoCabeca,
    pivo: [centroOval[0], centroOval[1], zOval + 0.35 * D],
    anelBoca: Uint16Array.from(anel),
    anelBocaV: Float32Array.from(anelV),
    D,
    caixa,
    olhos: [(olhoD[0] + olhoE[0]) / 2, (olhoD[1] + olhoE[1]) / 2],
    w,
    h,
  };
}

/** Posição de cada vértice (px da foto) na pose dada. `saida` precisa ter 2·n posições. */
export function deformar(m: Malha, p: Pose, saida: Float32Array): Float32Array {
  const { n, repouso, z, pesoCabeca, pivo } = m;
  const cy = Math.cos(p.guinada);
  const sy = Math.sin(p.guinada);
  const cp = Math.cos(p.arfagem);
  const sp = Math.sin(p.arfagem);
  const cr = Math.cos(p.rolagem);
  const sr = Math.sin(p.rolagem);
  const temCabeca = p.guinada !== 0 || p.arfagem !== 0 || p.rolagem !== 0;
  for (let k = 0; k < n; k++) {
    const i = k * 2;
    let x =
      repouso[i] +
      m.campoBoca[i] * p.boca +
      m.campoPiscarDir[i] * p.piscarDir +
      m.campoPiscarEsq[i] * p.piscarEsq +
      m.campoSobrancelha[i] * p.sobrancelha +
      m.campoSorriso[i] * p.sorriso +
      m.campoRespiracao[i] * p.respiracao;
    let y =
      repouso[i + 1] +
      m.campoBoca[i + 1] * p.boca +
      m.campoPiscarDir[i + 1] * p.piscarDir +
      m.campoPiscarEsq[i + 1] * p.piscarEsq +
      m.campoSobrancelha[i + 1] * p.sobrancelha +
      m.campoSorriso[i + 1] * p.sorriso +
      m.campoRespiracao[i + 1] * p.respiracao;
    const wc = pesoCabeca[k];
    if (temCabeca && wc > 0) {
      // rotação em torno do pivô (guinada em y, arfagem em x, rolagem em z), projeção ortográfica
      let px = x - pivo[0];
      let py = y - pivo[1];
      let pz = z[k] - pivo[2];
      // guinada
      let t = px * cy + pz * sy;
      pz = -px * sy + pz * cy;
      px = t;
      // arfagem
      t = py * cp - pz * sp;
      pz = py * sp + pz * cp;
      py = t;
      // rolagem
      t = px * cr - py * sr;
      py = px * sr + py * cr;
      px = t;
      x += (px + pivo[0] - x) * wc;
      y += (py + pivo[1] - y) * wc;
    }
    saida[i] = x;
    saida[i + 1] = y;
  }
  return saida;
}

/**
 * Enquadramento "cobrir" a tela com o rosto à vista: escala (px da foto → px da tela) e deslocamento.
 * O rosto fica centrado na horizontal e com os olhos a ~38% da altura, sem mostrar além das bordas da foto.
 */
export function enquadrar(m: Pick<Malha, "w" | "h" | "olhos" | "caixa">, telaW: number, telaH: number, folga = 1.06) {
  const s = Math.max(telaW / m.w, telaH / m.h) * folga;
  const larg = m.w * s;
  const alt = m.h * s;
  const centroX = (m.caixa[0] + m.caixa[2]) / 2;
  let ox = telaW / 2 - centroX * s;
  let oy = telaH * 0.38 - m.olhos[1] * s;
  ox = Math.min(0, Math.max(telaW - larg, ox));
  oy = Math.min(0, Math.max(telaH - alt, oy));
  return { s, ox, oy };
}
