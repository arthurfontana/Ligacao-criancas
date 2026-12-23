// Voz no navegador: fábrica do controlador da ligação com as dependências reais.
// Contrato em ./api.ts. Conexão: WebRTC com a OpenAI via /api/sessao (ou o simulador, se o servidor disser).
import type { ResumoResposta, SessaoResposta } from "@/lib/types";
import type { CallController, CallOptions } from "./api";
import { AUDIO_CONSTRAINTS, AUDIO_VIVA_VOZ, createAudioOut, liveSupported, type AudioOut } from "./audio-out";
import { createCallController, type CallDeps, type Clock } from "./controller";
import { ApiError, postJson, type RealtimeLink } from "./link";
import type { MockOpts } from "./mock-link";
import { browserEnv } from "./wakelock";
import { createPeer } from "./webrtc";

export type * from "./api";
export { liveSupported };

const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

/**
 * Cria a oferta WebRTC, manda para o servidor do app (que fala com a OpenAI) e abre a conexão.
 * Se o servidor estiver no modo simulado, troca pelo simulador local.
 */
export async function conectar<R extends { sdp: string; simulado: boolean }>(
  caminho: string,
  corpo: object,
  mic: MediaStream | null,
  audio: AudioOut,
  mock: (r: R) => MockOpts,
): Promise<{ link: RealtimeLink; resposta: R }> {
  let peer: Awaited<ReturnType<typeof createPeer>>;
  try {
    peer = await createPeer(mic);
  } catch {
    throw new ApiError(0, "Não consegui abrir a conexão de voz neste aparelho. Atualize o navegador e tente de novo.");
  }
  let resposta: R;
  try {
    resposta = await postJson<R>(caminho, { ...corpo, sdp: peer.sdp });
  } catch (e) {
    peer.close();
    throw e;
  }
  if (resposta.simulado) {
    peer.close();
    if (!audio.ctx) throw new ApiError(0, "Este aparelho não liberou o áudio.");
    const { createMockLink } = await import("./mock-link");
    return { link: createMockLink(audio.ctx, mic, mock(resposta)), resposta };
  }
  return { link: await peer.finish(resposta.sdp), resposta };
}

/** Dependências reais (navegador). */
export function browserDeps(opts: CallOptions, over: Partial<CallDeps> = {}): CallDeps {
  return {
    createAudio: () => createAudioOut({ vivaVoz: opts.vivaVoz }),
    getMic: () => navigator.mediaDevices.getUserMedia({ audio: opts.vivaVoz ? AUDIO_VIVA_VOZ : AUDIO_CONSTRAINTS }),
    connect: (pedido, mic, audio) =>
      conectar<SessaoResposta>("/api/sessao", pedido, mic, audio, () => ({ cfg: opts.cfg, interromper: opts.voz.interromper })),
    summary: async (p) => (await postJson<ResumoResposta>("/api/resumo", p)).resumo,
    clock: realClock,
    env: browserEnv(),
    ...over,
  };
}

/**
 * Cria o controlador de uma ligação. Uma instância por ligação: depois de hangup() nada mais funciona;
 * crie outra para "Ligar de novo".
 */
export function createCall(opts: CallOptions, deps?: Partial<CallDeps>): CallController {
  return createCallController(opts, browserDeps(opts, deps));
}
