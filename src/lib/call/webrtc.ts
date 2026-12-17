// WebRTC com a OpenAI Realtime ("unified interface"): o navegador cria a oferta, o servidor do app a leva
// à OpenAI com a chave e devolve a resposta SDP. Áudio pela faixa; eventos JSON pelo canal "oai-events".
import { ApiError, MSG_REDE, type ClientEvent, type LinkStatus, type RealtimeLink, type ServerEvent } from "./link";

const ABRIR_MS = 12_000;
/** "disconnected" às vezes volta sozinho (troca de Wi-Fi para 4G): espera um pouco antes de reconectar. */
const DESCONECTADO_MS = 3_000;

export type Peer = {
  /** Oferta SDP para mandar ao servidor. */
  sdp: string;
  /** Aplica a resposta SDP e espera o canal de dados abrir. */
  finish(answerSdp: string): Promise<RealtimeLink>;
  close(): void;
};

/** Cria o RTCPeerConnection e a oferta. Sem microfone (Testar voz), só recebe áudio. */
export async function createPeer(mic: MediaStream | null): Promise<Peer> {
  const pc = new RTCPeerConnection();
  const remote = new MediaStream();
  pc.ontrack = (e) => {
    if (e.track.kind === "audio" && !remote.getTracks().includes(e.track)) remote.addTrack(e.track);
  };
  const faixas = mic?.getAudioTracks() ?? [];
  if (faixas.length) for (const t of faixas) pc.addTrack(t, mic!);
  else pc.addTransceiver("audio", { direction: "recvonly" });
  const dc = pc.createDataChannel("oai-events");
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);

  let fechado = false;
  const close = () => {
    if (fechado) return;
    fechado = true;
    try {
      dc.close();
    } catch {
      /* já fechado */
    }
    try {
      pc.close();
    } catch {
      /* já fechado */
    }
  };

  return {
    sdp: offer.sdp ?? "",
    close,
    async finish(answerSdp) {
      try {
        await pc.setRemoteDescription({ type: "answer", sdp: answerSdp });
      } catch {
        close();
        throw new ApiError(502, "A conexão com a OpenAI não abriu. Tente de novo.");
      }
      await new Promise<void>((resolve, reject) => {
        if (dc.readyState === "open") return resolve();
        const t = setTimeout(() => {
          close();
          reject(new ApiError(0, MSG_REDE));
        }, ABRIR_MS);
        dc.addEventListener("open", () => (clearTimeout(t), resolve()), { once: true });
      });
      return linkDe(pc, dc, remote, close, () => fechado);
    },
  };
}

function linkDe(pc: RTCPeerConnection, dc: RTCDataChannel, remote: MediaStream, close: () => void, fechado: () => boolean): RealtimeLink {
  const ouvintes = new Set<(ev: ServerEvent) => void>();
  const status = new Set<(s: LinkStatus) => void>();
  let avisou = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const caiu = () => {
    if (fechado() || avisou) return;
    avisou = true;
    for (const fn of status) fn("caiu");
  };
  dc.addEventListener("message", (m) => {
    let ev: ServerEvent | null = null;
    try {
      ev = JSON.parse(String(m.data)) as ServerEvent;
    } catch {
      return;
    }
    if (ev && typeof ev.type === "string") for (const fn of ouvintes) fn(ev);
  });
  dc.addEventListener("close", caiu);
  pc.addEventListener("connectionstatechange", () => {
    const s = pc.connectionState;
    if (timer) clearTimeout(timer);
    timer = null;
    if (s === "failed" || s === "closed") caiu();
    else if (s === "disconnected") timer = setTimeout(caiu, DESCONECTADO_MS);
  });
  return {
    audio: remote,
    send(ev: ClientEvent) {
      if (dc.readyState === "open") dc.send(JSON.stringify(ev));
    },
    onEvent: (fn) => void ouvintes.add(fn),
    onStatus: (fn) => void status.add(fn),
    close() {
      if (timer) clearTimeout(timer);
      close();
      for (const t of remote.getTracks()) t.stop();
    },
  };
}
