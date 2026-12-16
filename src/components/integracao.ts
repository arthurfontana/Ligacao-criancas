/**
 * Costura entre as telas e os módulos dos outros agentes (voz: src/lib/call, cena: src/components/scene).
 * Com `?fake=1` na URL, tudo vira de mentirinha (dev/fakes.ts) para ver as telas sem servidor nem microfone.
 * Fora disso, usa as implementações reais.
 */
import { createCall as createCallReal, liveSupported as liveSupportedReal, requestMicPermission as requestMicReal } from "@/lib/call";
import type { CallController, CallOptions } from "@/lib/call/api";
import type { ConversaCfg } from "@/lib/types";
import { createFakeCall, diagFake, fakeAtivo, type DiagFake } from "./dev/fakes";

export type DiagResultado = { st: "ok" | "warn" | "fail"; info: string };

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

// ---- Diagnóstico (src/lib/call/diag.ts, do Agente V). TEMPORÁRIO: trocar pelos imports reais quando o arquivo existir. ----
const indisponivel = async (): Promise<DiagResultado> => ({ st: "warn", info: "Teste ainda não disponível nesta versão." });

export const diagSuporte = async (): Promise<DiagResultado> => (fakeAtivo() ? diagFake("Microfone, áudio e WebAssembly disponíveis.", "ok", 200) : indisponivel());
export const diagMicrofone = async (_ms: number): Promise<DiagResultado> => (fakeAtivo() ? diagFake("Pico de volume 0,41 (bom).") : indisponivel());
export const diagCodigo = async (_codigo: string): Promise<DiagResultado> => (fakeAtivo() ? diagFake("Código aceito.") : indisponivel());
export const diagSessao = async (_codigo: string, _cfg: ConversaCfg): Promise<DiagResultado> => (fakeAtivo() ? diagFake("Sessão criada, 10 minutos.") : indisponivel());
export const diagProvedor = async (_codigo: string, _voz: string, _tom: number): Promise<DiagResultado> => (fakeAtivo() ? diagFake("1ª frase em 0,9 s, 1º áudio em 1,6 s, pico 0,32.", "warn", 700) : indisponivel());
export const diagTranscricao = async (_codigo: string): Promise<DiagResultado> => (fakeAtivo() ? diagFake("Ouvi: \"oi papai noel\".", "ok", 800) : indisponivel());
export const diagSino = async (): Promise<DiagResultado> => (fakeAtivo() ? diagFake("AudioContext em funcionamento.") : indisponivel());
export async function testarVoz(_codigo: string, _voz: string, _tom: number, _personagem: "papai-noel" | "foto"): Promise<void> {
  if (fakeAtivo()) {
    await diagFake("", "ok", 900);
    return;
  }
  throw new Error("Teste de voz ainda não disponível nesta versão.");
}
export type { DiagFake };
