// Saída de áudio do personagem: a faixa remota toca num <audio> (o cancelamento de eco do navegador
// funciona melhor assim) e um AnalyserNode mede o volume a cada quadro para a boca do desenho.
// O mesmo AudioContext toca o toque do telefone e os "blips".

export interface AudioOut {
  readonly ctx: AudioContext | null;
  /** Começa a tocar e medir esta faixa (troca a anterior, na reconexão). */
  attach(stream: MediaStream): void;
  /** Chamar num gesto do usuário (Atender): retoma o AudioContext e o <audio> no iPhone. */
  unlock(): void;
  /** Volume RMS (0..1) agora. */
  level(): number;
  close(): void;
}

type AudioSessionNav = Navigator & { audioSession?: { type: string } };

/** Criar de forma SÍNCRONA dentro do toque do usuário (senão o celular não libera o áudio). */
export function createAudioOut(): AudioOut {
  let ctx: AudioContext | null = null;
  try {
    // iPhone: tocar e gravar ao mesmo tempo sem a voz cair para o fone de ouvido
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
  let analyser: AnalyserNode | null = null;
  let src: MediaStreamAudioSourceNode | null = null;
  const buf = new Float32Array(1024);

  const play = () => void el?.play().catch(() => {});

  return {
    ctx,
    attach(stream) {
      if (el) {
        el.srcObject = stream;
        play();
      }
      try {
        src?.disconnect();
        if (!ctx) return;
        analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        src = ctx.createMediaStreamSource(stream);
        // só mede: o som sai pelo <audio>, não pelo AudioContext (evita eco e volume em dobro)
        src.connect(analyser);
      } catch {
        analyser = null;
      }
    },
    unlock() {
      void ctx?.resume().catch(() => {});
      play();
    },
    level() {
      if (!analyser) return 0;
      try {
        analyser.getFloatTimeDomainData(buf);
      } catch {
        return 0;
      }
      let s = 0;
      for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
      return Math.sqrt(s / buf.length);
    },
    close() {
      try {
        src?.disconnect();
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
