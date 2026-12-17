/**
 * Avatar 3D: partes puras (sem DOM, sem WebGL) da expressão do rosto.
 * Boca pelo volume da voz, piscar, poses por modo, balanço da cabeça e enquadramento do busto.
 * Os valores seguem os 52 blendshapes ARKit (0..1) que o renderizador de Gaussian splat espera.
 */
import type { SceneMode } from "../api";
import { MOUTH_REST } from "../mouth";

export const GRAUS = Math.PI / 180;

const limita = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const finito = (v: number, padrao = 0) => (Number.isFinite(v) ? v : padrao);

// ---------------------------------------------------------------- blendshapes

/** Os 52 nomes, como o renderizador os lê (ele chama `cheekPuff` de `mouthCheekPuff`). */
export const NOMES_ARKIT = [
  "browDownLeft", "browDownRight", "browInnerUp", "browOuterUpLeft", "browOuterUpRight",
  "mouthCheekPuff", "cheekSquintLeft", "cheekSquintRight", "eyeBlinkLeft", "eyeBlinkRight",
  "eyeLookDownLeft", "eyeLookDownRight", "eyeLookInLeft", "eyeLookInRight",
  "eyeLookOutLeft", "eyeLookOutRight", "eyeLookUpLeft", "eyeLookUpRight",
  "eyeSquintLeft", "eyeSquintRight", "eyeWideLeft", "eyeWideRight",
  "jawForward", "jawLeft", "jawOpen", "jawRight",
  "mouthClose", "mouthDimpleLeft", "mouthDimpleRight", "mouthFrownLeft", "mouthFrownRight",
  "mouthFunnel", "mouthLeft", "mouthLowerDownLeft", "mouthLowerDownRight",
  "mouthPressLeft", "mouthPressRight", "mouthPucker", "mouthRight",
  "mouthRollLower", "mouthRollUpper", "mouthShrugLower", "mouthShrugUpper",
  "mouthSmileLeft", "mouthSmileRight", "mouthStretchLeft", "mouthStretchRight",
  "mouthUpperUpLeft", "mouthUpperUpRight", "noseSneerLeft", "noseSneerRight", "tongueOut",
] as const;

export type Blendshapes = Record<string, number>;

/** Rosto neutro: todos os 52 em zero. Sempre devolve um objeto novo (o renderizador pode alterá-lo). */
export function rostoNeutro(): Blendshapes {
  const o: Blendshapes = {};
  for (const n of NOMES_ARKIT) o[n] = 0;
  return o;
}

// ---------------------------------------------------------------------- boca

/** jawOpen com a boca toda aberta (a fala natural fica entre 0,15 e 0,45; acima disso parece grito). */
export const JAW_MAXIMO = 0.5;

/** Abertura da boca do `createMouthDriver` (repouso ~0,04; aberta 1) → fração 0..1 acima do repouso. */
export function aberturaUtil(abertura: number): number {
  const a = finito(abertura, MOUTH_REST);
  return limita((a - MOUTH_REST) / (1 - MOUTH_REST), 0, 1);
}

/** Abertura da boca → jawOpen. No repouso dá exatamente 0; boca toda aberta dá JAW_MAXIMO. */
export function jawDaBoca(abertura: number): number {
  return JAW_MAXIMO * aberturaUtil(abertura);
}

export interface BocaBlendshapes {
  jawOpen: number;
  mouthFunnel: number;
  mouthClose: number;
  mouthLowerDownLeft: number;
  mouthLowerDownRight: number;
  mouthUpperUpLeft: number;
  mouthUpperUpRight: number;
}

/**
 * Boca inteira a partir da abertura (0..1) e do tempo em segundos. Além do queixo, mexe um pouco o
 * "ô" dos lábios e a pressão de fechar, variando devagar no tempo para não parecer robô.
 */
export function bocaParaBlendshapes(abertura: number, tSeg: number): BocaBlendshapes {
  const x = aberturaUtil(abertura);
  const t = finito(tSeg);
  const vai = 0.5 + 0.5 * Math.sin(t * 4.3 + Math.sin(t * 1.7) * 2); // 0..1, nunca igual duas vezes seguidas
  const vem = 0.5 + 0.5 * Math.sin(t * 6.1 + 1.3);
  return {
    jawOpen: JAW_MAXIMO * x,
    // "ô"/"u" de leve, mais forte nas aberturas médias; nunca estoura a ponto de virar bico
    mouthFunnel: limita(x * (0.05 + 0.2 * vai) * (1 - 0.4 * x), 0, 0.3),
    // lábios se juntam quando a boca está fechada; some ao abrir
    mouthClose: limita((1 - Math.min(1, x * 4)) * 0.04 + x * 0.06 * vem, 0, 0.12),
    mouthLowerDownLeft: x * 0.14,
    mouthLowerDownRight: x * 0.14,
    mouthUpperUpLeft: x * 0.07 * vem,
    mouthUpperUpRight: x * 0.07 * vem,
  };
}

// -------------------------------------------------------------------- piscar

/** Mesmos 7 quadros dos padrões de piscar do controlador de referência (à 30 quadros por segundo). */
export const PADROES_PISCAR: readonly (readonly number[])[] = [
  [0.1, 0.3, 0.7, 1.0, 0.7, 0.3, 0.1],
  [0.15, 0.4, 0.8, 1.0, 0.6, 0.25, 0.1],
  [0.1, 0.35, 0.75, 1.0, 0.75, 0.35, 0.1],
  [0.2, 0.5, 0.9, 1.0, 0.7, 0.3, 0.05],
];
export const PISCAR_QUADRO_MS = 33;
export const PISCAR_MIN_MS = 2000;
export const PISCAR_MAX_MS = 5000;

export type Aleatorio = () => number;

/** Intervalo até o próximo piscar: 2 a 5 s. */
export function intervaloPiscar(rnd: Aleatorio = Math.random): number {
  return PISCAR_MIN_MS + limita(rnd(), 0, 1) * (PISCAR_MAX_MS - PISCAR_MIN_MS);
}

export interface EstadoPiscar {
  /** Instante em que o próximo piscar começa. */
  proximoEm: number;
  /** Início do piscar em andamento (-1 = não está piscando). */
  inicio: number;
  padrao: readonly number[];
  intensidade: number;
}

export function novoPiscar(agoraMs: number, rnd: Aleatorio = Math.random): EstadoPiscar {
  return { proximoEm: agoraMs + 900 + rnd() * 1500, inicio: -1, padrao: PADROES_PISCAR[0], intensidade: 1 };
}

/**
 * Avança o piscar até `agoraMs` e devolve o fechamento das pálpebras (0..1).
 * Baseado no tempo, não em quadros: a 2 fps o piscar apenas pula quadros, como no vídeo de verdade.
 */
export function passoPiscar(s: EstadoPiscar, agoraMs: number, rnd: Aleatorio = Math.random): number {
  if (s.inicio < 0) {
    if (agoraMs < s.proximoEm) return 0;
    s.inicio = agoraMs;
    s.padrao = PADROES_PISCAR[Math.min(PADROES_PISCAR.length - 1, Math.floor(rnd() * PADROES_PISCAR.length))];
    s.intensidade = 0.8 + rnd() * 0.2;
  }
  const quadro = Math.floor((agoraMs - s.inicio) / PISCAR_QUADRO_MS);
  if (quadro >= s.padrao.length) {
    s.inicio = -1;
    s.proximoEm = agoraMs + intervaloPiscar(rnd);
    return 0;
  }
  return s.padrao[Math.max(0, quadro)] * s.intensidade;
}

// ------------------------------------------------------------------- poses

/** Tudo o que o modo muda no rosto e na cabeça. Graus para ângulos; 0..1 para blendshapes. */
export interface Pose {
  rollGraus: number;
  pitchGraus: number;
  yawGraus: number;
  sorriso: number;
  sobrancelhaInterna: number;
  sobrancelhaExterna: number;
  olharCima: number;
  bochecha: number;
  /** 0..1: quanto do balanço de fala está ativo. */
  balanco: number;
}

const POSE_BASE: Pose = {
  rollGraus: 0, pitchGraus: 0, yawGraus: 0,
  sorriso: 0.1, sobrancelhaInterna: 0.02, sobrancelhaExterna: 0.02, olharCima: 0, bochecha: 0.04, balanco: 0,
};

/** Pose-alvo de cada modo da cena. Modo desconhecido cai em "idle". */
export function poseDoModo(modo: SceneMode | string): Pose {
  switch (modo) {
    case "ouvindo":
      // cabeça levemente inclinada, sorriso leve e sobrancelhas um pouco erguidas: "estou ouvindo"
      return { ...POSE_BASE, rollGraus: 3, pitchGraus: 0.4, sorriso: 0.26, sobrancelhaInterna: 0.16, sobrancelhaExterna: 0.14, bochecha: 0.1 };
    case "pensando":
      // olhar para cima, sobrancelhas de dúvida e inclinação para o outro lado
      return { ...POSE_BASE, rollGraus: -3.5, yawGraus: 2.5, pitchGraus: 1, sorriso: 0.04, sobrancelhaInterna: 0.5, sobrancelhaExterna: 0.2, olharCima: 0.7, bochecha: 0 };
    case "falando":
      return { ...POSE_BASE, sorriso: 0.2, sobrancelhaInterna: 0.08, sobrancelhaExterna: 0.06, bochecha: 0.08, balanco: 1 };
    default:
      return { ...POSE_BASE };
  }
}

/** Passo do suavizado exponencial por tempo (independente do fps). tau em ms. */
export function suavizar(atual: number, alvo: number, dtMs: number, tauMs: number): number {
  const dt = Number.isFinite(dtMs) ? Math.max(0, dtMs) : 0;
  const v = atual + (alvo - atual) * (1 - Math.exp(-dt / Math.max(1, tauMs)));
  return Math.abs(alvo - v) < 0.0005 ? alvo : v;
}

/** Aproxima a pose atual da pose-alvo. Devolve uma pose nova. */
export function misturarPose(atual: Pose, alvo: Pose, dtMs: number, tauMs = 280): Pose {
  const o = { ...atual };
  for (const k of Object.keys(alvo) as (keyof Pose)[]) o[k] = suavizar(atual[k], alvo[k], dtMs, tauMs);
  return o;
}

// ------------------------------------------------------------------- aceno

export const ACENO_PADRAO_MS = 1600;

/** Envelope do aceno (0..1) em `agoraMs`: sobe e desce suave durante `duracaoMs`. 0 fora da janela. */
export function envelopeAceno(agoraMs: number, inicioMs: number, duracaoMs: number): number {
  if (!(duracaoMs > 0) || inicioMs < 0) return 0;
  const p = (agoraMs - inicioMs) / duracaoMs;
  if (p <= 0 || p >= 1) return 0;
  // sobe e desce com a curva do seno, achatada no topo para ficar um tempo no sorriso largo
  return Math.min(1, Math.sin(Math.PI * p) * 1.5);
}

// ------------------------------------------------------- quadro de expressão

export interface EntradaQuadro {
  pose: Pose;
  /** Abertura da boca 0..1 do mouthDriver. */
  abertura: number;
  /** Fechamento das pálpebras 0..1 (de passoPiscar). */
  piscar: number;
  tSeg: number;
  /** Envelope do aceno 0..1. */
  aceno: number;
}

/** Monta os 52 blendshapes do quadro. Cada valor fica em 0..1. */
export function montarExpressao(e: EntradaQuadro): Blendshapes {
  const o = rostoNeutro();
  const p = e.pose;
  const boca = bocaParaBlendshapes(e.abertura, e.tSeg);
  const ac = limita(e.aceno, 0, 1);

  o.jawOpen = boca.jawOpen;
  o.mouthFunnel = boca.mouthFunnel;
  o.mouthClose = boca.mouthClose;
  o.mouthLowerDownLeft = boca.mouthLowerDownLeft;
  o.mouthLowerDownRight = boca.mouthLowerDownRight;
  o.mouthUpperUpLeft = boca.mouthUpperUpLeft;
  o.mouthUpperUpRight = boca.mouthUpperUpRight;

  // sorriso: quando a boca abre, o sorriso diminui um pouco (senão estica demais os lábios)
  const sorriso = limita(p.sorriso + 0.8 * ac, 0, 1) * (1 - 0.3 * aberturaUtil(e.abertura));
  o.mouthSmileLeft = sorriso;
  o.mouthSmileRight = sorriso;
  o.cheekSquintLeft = limita(p.bochecha + 0.45 * ac + sorriso * 0.25, 0, 0.8);
  o.cheekSquintRight = o.cheekSquintLeft;
  o.eyeSquintLeft = 0.25 * ac;
  o.eyeSquintRight = 0.25 * ac;
  o.mouthDimpleLeft = 0.35 * ac;
  o.mouthDimpleRight = 0.35 * ac;

  o.browInnerUp = limita(p.sobrancelhaInterna + 0.15 * ac, 0, 1);
  o.browOuterUpLeft = limita(p.sobrancelhaExterna + 0.25 * ac, 0, 1);
  o.browOuterUpRight = o.browOuterUpLeft;

  o.eyeLookUpLeft = limita(p.olharCima, 0, 1);
  o.eyeLookUpRight = o.eyeLookUpLeft;

  // piscar por cima de tudo
  const fecha = limita(e.piscar, 0, 1);
  o.eyeBlinkLeft = fecha;
  o.eyeBlinkRight = fecha;

  for (const k of Object.keys(o)) o[k] = limita(finito(o[k]), 0, 1);
  return o;
}

// ----------------------------------------------------------- cabeça (pescoço)

/** Fases fixas por cena: somadas a senos de frequências sem relação, o balanço nunca repete. */
export type Fases = readonly [number, number, number, number];

/**
 * Rotação extra do osso do pescoço em radianos, na ordem [pitch, yaw, roll] (Euler YXZ do renderizador).
 * Soma: inclinação do modo + respiração mínima + balanço de fala (com aceno que segue a boca) + aceno.
 */
export function posturaDaCabeca(pose: Pose, abertura: number, tSeg: number, aceno: number, fases: Fases): [number, number, number] {
  const t = finito(tSeg);
  const [f0, f1, f2, f3] = fases;
  const a = limita(pose.balanco, 0, 1);
  const ac = limita(aceno, 0, 1);
  const w = 2 * Math.PI;

  // respiração/balanço mínimo, sempre presente
  const respPitch = 0.35 * Math.sin(w * 0.22 * t + f3);
  const respYaw = 0.3 * Math.sin(w * 0.13 * t + f0);

  // balanço de fala
  const yawFala = 2.0 * a * (0.6 * Math.sin(w * 0.31 * t + f0) + 0.4 * Math.sin(w * 0.53 * t + f1));
  const rollFala = 1.0 * a * Math.sin(w * 0.23 * t + f2);
  const pitchFala = 1.1 * a * Math.sin(w * 0.41 * t + f3) + 1.8 * a * aberturaUtil(abertura);

  // aceno de cabeça: sobe e desce ~2,4 vezes por segundo, com leve balanço de lado
  const pitchAceno = 4.5 * ac * Math.sin(w * 2.4 * t);
  const rollAceno = 2.2 * ac * Math.sin(w * 1.2 * t + 0.6);

  return [
    (pose.pitchGraus + respPitch + pitchFala + pitchAceno) * GRAUS,
    (pose.yawGraus + respYaw + yawFala) * GRAUS,
    (pose.rollGraus + rollFala + rollAceno) * GRAUS,
  ];
}

// ------------------------------------------------------------- enquadramento

export interface Enquadramento {
  /** Centro vertical da vista, em fração da altura da vista padrão da câmera (0 = topo). */
  centroY: number;
  /** Altura recortada da vista padrão (fração dela). Menor = mais perto. */
  altura: number;
}

/**
 * Medidas do busto na vista padrão da câmera do renderizador, em fração da altura dessa vista
 * (medidas com os avatares de exemplo do LAM, cuja cabeça FLAME tem sempre a mesma escala).
 */
export const BUSTO = {
  /** Onde o busto termina embaixo (a borda se dissolve num degradê). */
  base: 0.681,
  /** Topo do cabelo. */
  topo: 0.292,
  /** Largura de orelha a orelha. */
  larguraCabeca: 0.192,
};
/** Quanto da largura da tela a cabeça deve ocupar quando a tela é estreita (retrato). */
export const OCUPACAO_CABECA = 0.8;
/** Limites do recorte: mais perto que isto corta o topo da cabeça; mais longe deixa o busto pequeno. */
export const ALTURA_MIN = 0.46;
export const ALTURA_MAX = 0.85;
/** O busto termina um pouco abaixo da borda da tela, para o degradê de baixo não virar uma faixa escura. */
const BASE_NA_TELA = 1.02;

/**
 * Enquadramento do busto para um aspecto (largura/altura da tela).
 * Retrato de celular: a cabeça ocupa ~80% da largura e os ombros encostam embaixo.
 * Paisagem: a mesma altura do retrato, então o rosto aparece inteiro, com o fundo nas laterais.
 */
export function enquadrarBusto(aspecto: number): Enquadramento {
  const a = Number.isFinite(aspecto) && aspecto > 0 ? aspecto : 390 / 844;
  const altura = limita(BUSTO.larguraCabeca / (OCUPACAO_CABECA * a), ALTURA_MIN, ALTURA_MAX);
  return { centroY: BUSTO.base - (BASE_NA_TELA - 0.5) * altura, altura };
}

export interface VistaCamera {
  fullWidth: number;
  fullHeight: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Parâmetros do `camera.setViewOffset` para o enquadramento. Não dependem do aspecto da câmera:
 * o three.js só usa as razões, então o recorte continua certo quando o renderizador atualiza o aspecto.
 */
export function vistaDoBusto(enq: Enquadramento): VistaCamera {
  const zoom = 1 / enq.altura;
  return { fullWidth: zoom, fullHeight: zoom, x: (zoom - 1) / 2, y: enq.centroY * zoom - 0.5, width: 1, height: 1 };
}
