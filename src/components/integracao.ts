/**
 * Costura entre as telas e os módulos dos outros agentes (voz: src/lib/call, cena: src/components/scene).
 * Com `?fake=1` na URL, tudo vira de mentirinha (dev/fakes.ts) para ver as telas sem servidor nem microfone.
 * Fora disso, usa as implementações reais.
 */
import { createCall as createCallReal, liveSupported as liveSupportedReal, requestMicPermission as requestMicReal } from "@/lib/call";
import type { CallController, CallOptions } from "@/lib/call/api";
import type { ConversaCfg } from "@/lib/types";
import {
  diagCodigo as diagCodigoReal,
  diagMicrofone as diagMicrofoneReal,
  diagProvedor as diagProvedorReal,
  diagSessao as diagSessaoReal,
  diagSino as diagSinoReal,
  diagSuporte as diagSuporteReal,
  diagTranscricao as diagTranscricaoReal,
  previewVoice,
  type DiagResult,
} from "@/lib/call/diag";
import { createFakeCall, diagFake, fakeAtivo } from "./dev/fakes";

export type DiagResultado = DiagResult;

export function criarCall(opts: CallOptions): CallController {
  return fakeAtivo() ? createFakeCall(opts) : createCallReal(opts);
}

export async function liberarMicrofone(): Promise<"ok" | "negado" | "indisponivel"> {
  if (fakeAtivo()) return "ok";
  return requestMicReal();
}

export function suportado(): boolean {
  return fakeAtivo() ? true : liveSupportedReal();
}

// ---- Diagnóstico e "Testar voz" (src/lib/call/diag.ts). Com ?fake=1 respondem de mentirinha. ----
export const diagSuporte = (): Promise<DiagResultado> => (fakeAtivo() ? diagFake("Microfone, áudio e WebAssembly disponíveis.", "ok", 200) : diagSuporteReal());
export const diagMicrofone = (ms: number): Promise<DiagResultado> => (fakeAtivo() ? diagFake("Pico de volume 0,41 (bom).") : diagMicrofoneReal(ms));
export const diagCodigo = (codigo: string): Promise<DiagResultado> => (fakeAtivo() ? diagFake("Código aceito.") : diagCodigoReal(codigo));
export const diagSessao = (codigo: string, cfg: ConversaCfg): Promise<DiagResultado> => (fakeAtivo() ? diagFake("Sessão criada, 10 minutos.") : diagSessaoReal(codigo, cfg));
export const diagProvedor = (codigo: string, voz: string, tom: number): Promise<DiagResultado> =>
  fakeAtivo() ? diagFake("1ª frase em 0,9 s, 1º áudio em 1,6 s, pico 0,32.", "warn", 700) : diagProvedorReal(codigo, voz, tom);
export const diagTranscricao = (codigo: string): Promise<DiagResultado> => (fakeAtivo() ? diagFake('Ouvi: "oi papai noel".', "ok", 800) : diagTranscricaoReal(codigo));
export const diagSino = (): Promise<DiagResultado> => (fakeAtivo() ? diagFake("AudioContext em funcionamento.") : diagSinoReal());
export const testarVoz = (codigo: string, voz: string, tom: number, personagem: "papai-noel" | "foto"): Promise<DiagResultado> =>
  fakeAtivo() ? diagFake("a voz falou (de mentirinha).", "ok", 900) : previewVoice(codigo, voz, tom, personagem);
