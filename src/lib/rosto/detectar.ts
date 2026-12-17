/**
 * Detecção do rosto numa foto, no próprio aparelho (MediaPipe Face Landmarker, 478 pontos).
 * Nada sai do celular: o motor (~15 MB, em public/mediapipe) e o modelo (~4 MB, em public/modelos) vêm do
 * nosso próprio site e ficam no cache do navegador depois da primeira vez.
 */
import { ROSTO_PONTOS, type Rosto } from "./tipos";

const WASM = "/mediapipe";
const MODELO = "/modelos/face_landmarker.task";
/** Fotos grandes não melhoram a detecção e deixam tudo lento: mede numa cópia de até 1024 px. */
const MAX_LADO = 1024;

type Detector = {
  detect: (img: HTMLCanvasElement) => { faceLandmarks?: { x: number; y: number; z: number }[][] };
  close?: () => void;
};

let detector: Promise<Detector> | null = null;

/**
 * O motor do MediaPipe escreve o próprio log (glog) no console: "INFO: Created TensorFlow Lite XNNPACK delegate…"
 * sai como console.error e "W1217 … gl_context.cc" como console.warn. Não são erros nossos: some só com essas
 * linhas (o resto passa igual), para não sujar o Diagnóstico nem os testes.
 */
const LOG_NATIVO = /^(INFO|WARNING): |^[IWE]\d{4} \d\d:\d\d:\d\d\.\d+ +\d+ [\w.]+:\d+\]/;
let silenciado = false;
function silenciarLogNativo() {
  if (silenciado || typeof console === "undefined") return;
  silenciado = true;
  for (const nivel of ["error", "warn", "info", "log"] as const) {
    const original = console[nivel].bind(console);
    console[nivel] = (...args: unknown[]) => {
      if (typeof args[0] === "string" && LOG_NATIVO.test(args[0])) return;
      original(...args);
    };
  }
}

async function criarDetector(delegate: "GPU" | "CPU"): Promise<Detector> {
  const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
  const arquivos = await FilesetResolver.forVisionTasks(WASM);
  return (await FaceLandmarker.createFromOptions(arquivos, {
    baseOptions: { modelAssetPath: MODELO, delegate },
    runningMode: "IMAGE",
    numFaces: 1,
    minFaceDetectionConfidence: 0.4,
    minFacePresenceConfidence: 0.4,
  })) as unknown as Detector;
}

/** Um detector por página (criar custa ~1 s). Tenta a GPU e cai na CPU se ela falhar. */
function obterDetector(): Promise<Detector> {
  if (!detector) {
    silenciarLogNativo();
    detector = criarDetector("GPU")
      .catch(() => criarDetector("CPU"))
      .catch((e: unknown) => {
        detector = null; // deixa tentar de novo numa próxima foto
        throw e;
      });
  }
  return detector;
}

async function desenhar(foto: Blob): Promise<{ canvas: HTMLCanvasElement; w: number; h: number; escala: number }> {
  let fonte: CanvasImageSource;
  let w: number;
  let h: number;
  let fechar = () => {};
  if (typeof createImageBitmap === "function") {
    const bmp = await createImageBitmap(foto, { imageOrientation: "from-image" });
    fonte = bmp;
    w = bmp.width;
    h = bmp.height;
    fechar = () => bmp.close();
  } else {
    const url = URL.createObjectURL(foto);
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } finally {
      URL.revokeObjectURL(url);
    }
    fonte = img;
    w = img.naturalWidth;
    h = img.naturalHeight;
  }
  try {
    const escala = Math.min(1, MAX_LADO / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * escala));
    canvas.height = Math.max(1, Math.round(h * escala));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("sem canvas");
    ctx.drawImage(fonte, 0, 0, canvas.width, canvas.height);
    return { canvas, w, h, escala };
  } finally {
    fechar();
  }
}

/**
 * Detecta o rosto principal da foto. Devolve os pontos em px da foto original (a mesma que a cena vai mostrar).
 * null = procurou e não achou rosto. Lança se não deu para procurar (motor não carregou, foto que não abre):
 * aí ninguém guarda "sem rosto" e dá para tentar de novo depois.
 */
export async function detectarRosto(foto: Blob): Promise<Rosto | null> {
  const [{ canvas, w, h }, det] = await Promise.all([desenhar(foto), obterDetector()]);
  const r = det.detect(canvas);
  const lm = r.faceLandmarks?.[0];
  if (!lm || lm.length < ROSTO_PONTOS) return null;
  const pts: number[] = new Array(ROSTO_PONTOS * 3);
  for (let i = 0; i < ROSTO_PONTOS; i++) {
    // x, y normalizados pela imagem; z na escala de x (largura)
    pts[i * 3] = Math.round(lm[i].x * w * 10) / 10;
    pts[i * 3 + 1] = Math.round(lm[i].y * h * 10) / 10;
    pts[i * 3 + 2] = Math.round(lm[i].z * w * 10) / 10;
  }
  return { v: 1, w, h, pts };
}

