// Voz no navegador: fábrica do controlador da ligação com as dependências reais.
// Contrato em ./api.ts (as telas dependem dele exatamente como está).
import type { CallController, CallOptions } from "./api";
import { createCallController, type CallDeps, type Clock } from "./controller";
import { createDeviceVoice } from "./device-voice";
import { AUDIO_CONSTRAINTS, createAudioEngine, liveSupported } from "./engine";
import { httpTransport } from "./transport";
import { browserEnv } from "./wakelock";

export type * from "./api";
export { liveSupported };

const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

/** Dependências reais (navegador). Exportado para o harness e o diagnóstico. */
export function browserDeps(over: Partial<CallDeps> = {}): CallDeps {
  return {
    transport: httpTransport(),
    createAudio: createAudioEngine,
    device: createDeviceVoice(),
    clock: realClock,
    env: browserEnv(),
    ...over,
  };
}

/**
 * Cria o controlador de uma ligação. `deps` é opcional (testes e harness injetam falsos).
 * Uma instância por ligação: depois de hangup() nada mais funciona; crie outra para "Ligar de novo".
 */
export function createCall(opts: CallOptions, deps?: Partial<CallDeps>): CallController {
  return createCallController(opts, browserDeps(deps));
}

/** Pede a permissão do microfone e fecha em seguida (botão "Liberar microfone" da área dos pais). */
export async function requestMicPermission(): Promise<"ok" | "negado" | "indisponivel"> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return "indisponivel";
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CONSTRAINTS });
    s.getTracks().forEach((t) => t.stop());
    return "ok";
  } catch (e) {
    const name = (e as { name?: string } | null)?.name ?? "";
    if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") return "negado";
    return "indisponivel";
  }
}
