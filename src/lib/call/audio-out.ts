// Saída de áudio do personagem.
//
// O som sai pelo AudioContext (Web Audio), como na v1: no celular, a faixa do WebRTC tocada direto num
// <audio> é tratada como "ligação telefônica" e vai para o alto-falante de ouvido (baixinho, volume de
// chamada). Pelo Web Audio ela vai para o alto-falante de verdade, no volume de mídia.
// O <audio> continua ligado à faixa, MUDO: no Chrome, a faixa remota só "anda" no Web Audio se estiver
// presa a um elemento de mídia. Se num aparelho o Web Audio não receber o som (alguns iPhones antigos),
// a saída troca sozinha para o <audio> (ver `speaking`).
// Um AnalyserNode mede o volume a cada quadro para a boca do desenho. O mesmo AudioContext toca o toque
// do telefone e os "blips".

export type Saida = "alto-falante" | "elemento";

export interface AudioOut {
  readonly ctx: AudioContext | null;
  /** Começa a tocar e medir esta faixa (troca a anterior, na reconexão). */
  attach(stream: MediaStream): void;
  /** Chamar num gesto do usuário (Atender): retoma o AudioContext e o <audio> no iPhone. */
  unlock(): void;
  /** O personagem começou/parou de falar (eventos da OpenAI): vigia se o som está mesmo saindo. */
  speaking(on: boolean): void;
  /** Por onde o som está saindo agora. */
  saida(): Saida;
  /** Volume RMS (0..1) agora. */
  level(): number;
  close(): void;
}

type AudioSessionNav = Navigator & { audioSession?: { type: string } };

/** Fala sem nenhum som no Web Audio por este tempo → troca para o <audio>. */
export const SILENCIO_SUSPEITO_MS = 1500;
const NIVEL_SILENCIO = 0.0005;
const PASSO_MS = 100;

/** Criar de forma SÍNCRONA dentro do toque do usuário (senão o celular não libera o áudio). */
export function createAudioOut(): AudioOut {
  let ctx: AudioContext | null = null;
  try {
    // iPhone: tocar e gravar ao mesmo tempo (igual à v1, que saía no alto-falante)
    const nav = navigator as AudioSessionNav;
    if (nav.audioSession) nav.audioSession.type = "play-and-record";
  } catch {
    /* sem audioSession */
  }
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    ctx = Ctor ? new Ctor() : null;
    void ctx?.resume().catch(() => {});
  } catch {
    ctx = null;
  }
  const el = typeof Audio !== "undefined" ? new Audio() : null;
  if (el) {
    el.autoplay = true;
    el.setAttribute("playsinline", "");
  }
  let saida: Saida = ctx ? "alto-falante" : "elemento";
  let analyser: AnalyserNode | null = null;
  let src: MediaStreamAudioSourceNode | null = null;
  let ganho: GainNode | null = null;
  let vigia: ReturnType<typeof setInterval> | null = null;
  const buf = new Float32Array(1024);

  const play = () => void el?.play().catch(() => {});
  const aplicarSaida = () => {
    if (el) el.muted = saida === "alto-falante";
  };

  function medir(): number {
    if (!analyser) return 0;
    try {
      analyser.getFloatTimeDomainData(buf);
    } catch {
      return 0;
    }
    let s = 0;
    for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / buf.length);
  }

  function pararVigia() {
    if (vigia) clearInterval(vigia);
    vigia = null;
  }

  /** O Web Audio não está recebendo o som: toca pelo <audio> (pode sair mais baixo, mas sai). */
  function usarElemento() {
    if (saida === "elemento") return;
    saida = "elemento";
    try {
      ganho?.disconnect();
    } catch {
      /* já desligado */
    }
    aplicarSaida();
    play();
  }

  return {
    ctx,
    attach(stream) {
      aplicarSaida();
      if (el) {
        el.srcObject = stream;
        play();
      }
      try {
        src?.disconnect();
        ganho?.disconnect();
        if (!ctx) return;
        analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        src = ctx.createMediaStreamSource(stream);
        src.connect(analyser);
        ganho = ctx.createGain();
        src.connect(ganho);
        if (saida === "alto-falante") ganho.connect(ctx.destination);
      } catch {
        analyser = null;
        usarElemento();
      }
    },
    unlock() {
      void ctx?.resume().catch(() => {});
      play();
    },
    speaking(on) {
      pararVigia();
      if (!on || saida !== "alto-falante") return;
      let mudoMs = 0;
      vigia = setInterval(() => {
        if (medir() > NIVEL_SILENCIO) return pararVigia(); // o som chegou: o Web Audio funciona neste aparelho
        mudoMs += PASSO_MS;
        if (mudoMs >= SILENCIO_SUSPEITO_MS) {
          pararVigia();
          usarElemento();
        }
      }, PASSO_MS);
    },
    saida: () => saida,
    level: medir,
    close() {
      pararVigia();
      try {
        src?.disconnect();
        ganho?.disconnect();
      } catch {
        /* já desligado */
      }
      if (el) {
        el.pause();
        el.srcObject = null;
      }
      analyser = null;
      void ctx?.close().catch(() => {});
    },
  };
}

/** Navegador com o que a ligação precisa? */
export function liveSupported(): boolean {
  try {
    return (
      typeof window !== "undefined" &&
      typeof RTCPeerConnection !== "undefined" &&
      !!navigator.mediaDevices?.getUserMedia &&
      !!(window.AudioContext ?? (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext)
    );
  } catch {
    return false;
  }
}

/** Microfone com cancelamento de eco (o alto-falante não pode "interromper" o personagem). */
export const AUDIO_CONSTRAINTS: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
