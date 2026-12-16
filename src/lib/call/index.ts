// STUB da coordenação: o Agente V substitui pela implementação real (mesma assinatura).
import type { CallController, CallOptions } from "./api";

export type * from "./api";

export function createCall(_opts: CallOptions): CallController {
  throw new Error("createCall ainda não implementado (Agente V)");
}

/** Pede a permissão do microfone e fecha em seguida (botão "Liberar microfone" da área dos pais). */
export async function requestMicPermission(): Promise<"ok" | "negado" | "indisponivel"> {
  throw new Error("requestMicPermission ainda não implementado (Agente V)");
}

/** getUserMedia, AudioContext/AudioWorklet e WebAssembly existem? */
export function liveSupported(): boolean {
  return false;
}
