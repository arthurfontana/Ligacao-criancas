/**
 * Costura entre as telas e os módulos de voz (src/lib/call) e cena (src/components/scene).
 * Com `?fake=1` na URL, tudo vira de mentirinha (dev/fakes.ts) para ver as telas sem servidor nem microfone.
 * (Para uma ligação simulada de ponta a ponta, rode o servidor com LIVE_MOCK=1.)
 */
import { createCall as createCallReal, liveSupported as liveSupportedReal } from "@/lib/call";
import type { CallController, CallOptions } from "@/lib/call/api";
import {
  diagCodigo as diagCodigoReal,
  diagMicrofone as diagMicrofoneReal,
  diagSino as diagSinoReal,
  diagSuporte as diagSuporteReal,
  previewVoice,
  type DiagResult,
} from "@/lib/call/diag";
import type { RetratoPedido } from "@/lib/types";
import { createFakeCall, diagFake, fakeAtivo } from "./dev/fakes";

export type DiagResultado = DiagResult;

export function criarCall(opts: CallOptions): CallController {
  return fakeAtivo() ? createFakeCall(opts) : createCallReal(opts);
}

export function suportado(): boolean {
  return fakeAtivo() ? true : liveSupportedReal();
}

// ---- Diagnóstico e "Testar voz" (src/lib/call/diag.ts). Com ?fake=1 respondem de mentirinha. ----
export const diagSuporte = (): Promise<DiagResultado> => (fakeAtivo() ? diagFake("WebRTC, microfone e Web Audio disponíveis.", "ok", 200) : diagSuporteReal());
export const diagMicrofone = (ms: number): Promise<DiagResultado> => (fakeAtivo() ? diagFake("Pico de volume 0,41 (bom).") : diagMicrofoneReal(ms));
export const diagCodigo = (codigo: string): Promise<DiagResultado> => (fakeAtivo() ? diagFake("Código aceito.") : diagCodigoReal(codigo));
export const diagSino = (): Promise<DiagResultado> => (fakeAtivo() ? diagFake("AudioContext funcionando.") : diagSinoReal());
/** Também é o teste "Conexão com a OpenAI" do diagnóstico. */
export const testarVoz = (codigo: string, voz: string, velocidade: number, personagem: "papai-noel" | "foto"): Promise<DiagResultado> =>
  fakeAtivo() ? diagFake("a voz falou (de mentirinha).", "ok", 900) : previewVoice(codigo, voz, velocidade, personagem);

/** Confere o código no servidor (/api/codigo, sem custo). "errado" = o servidor recusou o código. */
export async function conferirCodigo(codigo: string): Promise<{ r: "ok" | "errado" | "falhou"; texto: string }> {
  if (fakeAtivo()) return { r: "ok", texto: "Código aceito e guardado neste aparelho." };
  const d = await diagCodigoReal(codigo);
  if (d.st === "ok") return { r: "ok", texto: "Código aceito e guardado neste aparelho." };
  if (d.info.startsWith("Código de acesso incorreto")) return { r: "errado", texto: "Código incorreto. Confira e digite de novo." };
  return { r: "falhou", texto: d.info };
}

// ---- Retrato realista por IA (/api/retrato). ----

/**
 * Pede um retrato realista à IA e devolve a imagem (JPEG/PNG) pronta para guardar como foto do personagem.
 * Rejeita com Error de mensagem em português (código errado, limite, OpenAI recusou, sem internet…).
 * Com ?fake=1 devolve uma imagem de mentirinha desenhada no aparelho.
 */
export async function pedirRetrato(p: RetratoPedido): Promise<Blob> {
  if (fakeAtivo()) return retratoFake();
  const FALHA = "Não consegui criar o retrato agora. Confira a internet e tente de novo.";
  let r: Response;
  try {
    r = await fetch("/api/retrato", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(p),
      signal: AbortSignal.timeout(130_000),
    });
  } catch {
    throw new Error(FALHA);
  }
  let corpo: { error?: string; imagem?: string } | null = null;
  try {
    corpo = await r.json();
  } catch {
    corpo = null;
  }
  if (!r.ok) throw new Error(corpo?.error || FALHA);
  if (!corpo?.imagem) throw new Error(FALHA);
  try {
    return await (await fetch(corpo.imagem)).blob();
  } catch {
    throw new Error(FALHA);
  }
}

/** Imagem de mentirinha (?fake=1): rosto simples desenhado num canvas, em JPEG. */
async function retratoFake(): Promise<Blob> {
  await new Promise((r) => setTimeout(r, 600));
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 768;
  const g = c.getContext("2d");
  if (!g) throw new Error("Não consegui criar o retrato agora.");
  g.fillStyle = "#5a3828";
  g.fillRect(0, 0, 512, 768);
  g.fillStyle = "#b3261e";
  g.fillRect(70, 570, 372, 198);
  g.fillStyle = "#f1c9a5";
  g.beginPath();
  g.ellipse(256, 310, 130, 160, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#3b2218";
  for (const x of [205, 307]) {
    g.beginPath();
    g.ellipse(x, 295, 14, 9, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = "#9c4a3a";
  g.lineWidth = 8;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(210, 390);
  g.quadraticCurveTo(256, 430, 302, 390);
  g.stroke();
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Não consegui criar o retrato agora."))), "image/jpeg", 0.9));
}

/** Converte uma imagem em data URL (para mandar a foto no modo "foto"). */
export async function blobParaDataUrl(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result));
    fr.onerror = () => rej(new Error("Não consegui ler a foto."));
    fr.readAsDataURL(b);
  });
}
