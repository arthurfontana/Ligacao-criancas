// Motor de áudio da ligação (navegador): UM AudioContext para o toque, a voz e o VAD.
// Base: src/lib/live/engine.ts do Business Result (VAD Silero, reprodução sem lacunas, barge-in),
// com tom (playbackRate), AnalyserNode na saída e marcação do início de cada frase (legenda).
// Nada de acesso ao navegador no topo do módulo.
import { PCM_RATE } from "@/lib/types";
import { encodeWav, pcm16ToFloat32 } from "@/lib/wav";
import { base64ToBytes, rms } from "./pcm";
import { blip, ringOnce } from "./sounds";

export const VAD = { minSpeechMs: 250, maxSpeechMs: 30_000, bargeInMs: 350 } as const;
const ASSETS = "/vad/"; // copiados por scripts/copiar-vad.mjs
export const AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  channelCount: 1,
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

export function liveSupported(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  const w = window as unknown as Record<string, unknown>;
  return (
    !!navigator.mediaDevices?.getUserMedia &&
    !!(w.AudioContext || w.webkitAudioContext) &&
    typeof w.AudioWorkletNode !== "undefined" &&
    typeof WebAssembly === "object"
  );
}

/** Interromper o personagem? Só com áudio saindo, barge-in ligado e fala longa o bastante. */
export function shouldInterrupt(o: { audible: boolean; bargeIn: boolean; speechMs: number }): boolean {
  return o.audible && o.bargeIn && o.speechMs >= VAD.bargeInMs;
}

export type MicCallbacks = {
  onSpeechStart(): void;
  /** A cada quadro (~32 ms) enquanto a fala dura: ms desde o início dela. */
  onSpeechProgress(ms: number): void;
  /** Falso início (fala curta demais). */
  onMisfire(): void;
  /** Fala completa: WAV 16 kHz mono e duração em ms. */
  onSpeech(wav: Uint8Array, ms: number): void;
};

export interface Mic {
  /** Para de ouvir (o microfone continua aberto). Fala em andamento é descartada. */
  pause(): void;
  resume(): void;
  listening(): boolean;
  /** Fecha o VAD e o microfone. Idempotente; nenhum callback depois. */
  destroy(): void;
}

export type EngineCallbacks = {
  /** O áudio da frase `seg` começou a sair agora (troca a legenda). */
  onSegmentStart(seg: number): void;
  /** Todos os pedaços agendados terminaram naturalmente (pode ser só um vão entre frases). */
  onIdle(): void;
  log(s: string): void;
};

export interface AudioEngine {
  /** Estado do AudioContext ("running", "suspended", "closed", "interrupted"). */
  state(): string;
  /** Retoma o contexto (chamar dentro de um toque). */
  resume(): void;
  setRate(tom: number): void;
  /** Enfileira um pedaço (base64, int16 mono 22050 Hz) da frase `seg`, sem lacunas. */
  enqueue(pcmBase64: string, seg: number): void;
  stopPlayback(): void;
  /** Há áudio agendado/tocando. */
  playing(): boolean;
  /** RMS bruto (0..1) da saída neste instante (AnalyserNode). */
  level(): number;
  ringOnce(): number;
  blip(up: boolean): void;
  /** Abre microfone + VAD (pausado). Rejeita com o erro original (name "NotAllowedError" etc.). */
  openMic(cb: MicCallbacks, o: { silencioMs: number }): Promise<Mic>;
  /** Fecha tudo (reprodução, microfone, contexto). Idempotente. */
  close(): void;
}

type Ctor = typeof AudioContext;

function audioCtor(): Ctor | null {
  if (typeof window === "undefined") return null;
  return window.AudioContext ?? (window as unknown as { webkitAudioContext?: Ctor }).webkitAudioContext ?? null;
}

/** iPhone (Safari 16.4+): sessão de áudio para tocar e gravar ao mesmo tempo. */
function setAudioSession(type: string) {
  try {
    const s = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (s) s.type = type;
  } catch {
    /* sem audioSession */
  }
}

/** Saída da voz: fontes → GainNode → AnalyserNode → destino. Reutilizado no diagnóstico. */
export function createOutput(ctx: AudioContext) {
  const gain = ctx.createGain();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0;
  gain.connect(analyser);
  analyser.connect(ctx.destination);
  const buf = new Float32Array(analyser.fftSize);
  return {
    input: gain as AudioNode,
    level(): number {
      try {
        analyser.getFloatTimeDomainData(buf);
        return Math.min(1, rms(buf));
      } catch {
        return 0;
      }
    },
    disconnect() {
      try {
        gain.disconnect();
        analyser.disconnect();
      } catch {
        /* já desconectado */
      }
    },
  };
}

/**
 * Cria o motor. SÍNCRONO: chamar no começo do toque "Iniciar ligação" para o navegador liberar o áudio.
 * Lança se o navegador não tiver Web Audio.
 */
export function createAudioEngine(cb: EngineCallbacks): AudioEngine {
  const C = audioCtor();
  if (!C) throw new Error("Web Audio indisponível.");
  setAudioSession("play-and-record");
  const ctx = new C();
  let closed = false;
  if (ctx.state !== "running") void ctx.resume().catch(() => {});

  const out = createOutput(ctx);
  let rate = 1;

  // ---- Reprodução sem lacunas ----
  let nextStart = 0;
  let lastSeg = -1;
  const sources = new Set<AudioBufferSourceNode>();
  const segTimers = new Set<ReturnType<typeof setTimeout>>();

  function enqueue(pcmBase64: string, seg: number) {
    if (closed) return;
    let samples: Float32Array;
    try {
      samples = pcm16ToFloat32(base64ToBytes(pcmBase64));
    } catch {
      cb.log("pedaço de áudio inválido");
      return;
    }
    if (!samples.length) return;
    const buf = ctx.createBuffer(1, samples.length, PCM_RATE);
    buf.copyToChannel(new Float32Array(samples), 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    src.connect(out.input);
    const at = Math.max(ctx.currentTime, nextStart);
    // Com playbackRate < 1 o pedaço dura mais: o próximo começa no fim real deste.
    nextStart = at + buf.duration / rate;
    if (seg !== lastSeg) {
      lastSeg = seg;
      const ms = Math.max(0, (at - ctx.currentTime) * 1000);
      const t = setTimeout(() => {
        segTimers.delete(t);
        if (!closed) cb.onSegmentStart(seg);
      }, ms);
      segTimers.add(t);
    }
    sources.add(src);
    src.onended = () => {
      // stopPlayback remove a fonte antes: só o término natural chega aqui.
      if (!sources.delete(src)) return;
      try {
        src.disconnect();
      } catch {
        /* ok */
      }
      if (sources.size === 0 && !closed) {
        nextStart = 0;
        cb.onIdle();
      }
    };
    src.start(at);
  }

  function stopPlayback() {
    const all = [...sources];
    sources.clear();
    for (const t of segTimers) clearTimeout(t);
    segTimers.clear();
    lastSeg = -1;
    for (const s of all) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        /* já terminou */
      }
      try {
        s.disconnect();
      } catch {
        /* ok */
      }
    }
    nextStart = 0;
  }

  // ---- Microfone + VAD ----
  let mic: Mic | null = null;

  async function openMic(mcb: MicCallbacks, o: { silencioMs: number }): Promise<Mic> {
    let stream: MediaStream | null = null;
    let vad: import("@ricky0123/vad-web").MicVAD | null = null;
    let stopped = false;
    const stopTracks = () => stream?.getTracks().forEach((t) => t.stop());
    try {
      // Microfone e modelo em paralelo: o modelo (~17 MB com o runtime) é a parte lenta.
      const vadMod = import("@ricky0123/vad-web");
      stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CONSTRAINTS });
      if (closed) throw new Error("fechado");
      const { MicVAD } = await vadMod;

      let speechStartedAt: number | null = null;
      let discard = false; // pause() em andamento: a fala parcial que o VAD entrega é descartada
      let listening = false;
      let forcing = false;
      let maxTimer: ReturnType<typeof setTimeout> | null = null;
      const clearMax = () => {
        if (maxTimer) clearTimeout(maxTimer);
        maxTimer = null;
      };
      const endSpeech = () => {
        speechStartedAt = null;
        clearMax();
      };
      const s = stream;

      vad = await MicVAD.new({
        model: "v5",
        audioContext: ctx, // o mesmo contexto do toque e da voz (o VAD não o fecha)
        baseAssetPath: ASSETS,
        onnxWASMBasePath: ASSETS,
        // 0.0.31: redemptionMs/minSpeechMs são em ms.
        redemptionMs: o.silencioMs,
        minSpeechMs: VAD.minSpeechMs,
        positiveSpeechThreshold: 0.5,
        negativeSpeechThreshold: 0.35,
        submitUserSpeechOnPause: true, // usado no corte de 30 s; no pause público a fala é descartada
        startOnLoad: false,
        getStream: async () => s,
        // O mesmo stream entre pause/resume: não reabre o microfone (nem pede permissão de novo).
        pauseStream: async () => {},
        resumeStream: async (x) => x,
        ortConfig: (ort) => {
          ort.env.logLevel = "error";
        },
        onFrameProcessed: () => {
          if (stopped || speechStartedAt === null) return;
          mcb.onSpeechProgress(performance.now() - speechStartedAt);
        },
        onSpeechStart: () => {
          if (stopped || discard) return;
          speechStartedAt = performance.now();
          mcb.onSpeechStart();
          clearMax();
          maxTimer = setTimeout(() => void forceSubmit(), VAD.maxSpeechMs);
        },
        onVADMisfire: () => {
          endSpeech();
          if (!stopped && !discard) mcb.onMisfire();
        },
        onSpeechEnd: (audio: Float32Array) => {
          endSpeech();
          if (stopped || discard) return;
          mcb.onSpeech(encodeWav(audio, 16000), (audio.length / 16000) * 1000);
        },
      });
      if (closed) throw new Error("fechado");
      const v = vad;

      // Fala passou de 30 s: pause() com submitUserSpeechOnPause envia o trecho; start() segue ouvindo.
      async function forceSubmit() {
        if (stopped || forcing) return;
        forcing = true;
        try {
          await v.pause();
          if (!stopped && listening) await v.start();
        } catch {
          /* destruído no meio */
        } finally {
          forcing = false;
        }
      }

      // Inicializa já (worklet + ligação do stream) para falhas aparecerem no prepare, e pausa.
      await v.start();
      discard = true;
      await v.pause();
      discard = false;
      endSpeech();

      const m: Mic = {
        pause() {
          if (stopped || !listening) return;
          listening = false;
          clearMax();
          discard = true;
          void v
            .pause()
            .catch(() => {})
            .finally(() => {
              discard = false;
              endSpeech();
            });
        },
        resume() {
          if (stopped || listening) return;
          listening = true;
          void v.start().catch((e) => cb.log(`VAD não voltou: ${(e as Error)?.message ?? e}`));
        },
        listening: () => listening,
        destroy() {
          if (stopped) return;
          stopped = true;
          listening = false;
          clearMax();
          stopTracks();
          void v.destroy().catch(() => {});
        },
      };
      mic = m;
      return m;
    } catch (err) {
      stopped = true;
      stopTracks();
      if (vad) void vad.destroy().catch(() => {});
      throw err;
    }
  }

  return {
    state: () => (closed ? "closed" : ctx.state),
    resume() {
      if (closed) return;
      setAudioSession("play-and-record");
      if (ctx.state !== "running") void ctx.resume().catch(() => {});
    },
    setRate(tom) {
      rate = Math.min(2, Math.max(0.5, tom || 1));
    },
    enqueue,
    stopPlayback,
    playing: () => sources.size > 0,
    level: () => (closed ? 0 : out.level()),
    ringOnce: () => (closed ? 0 : ringOnce(ctx)),
    blip(up) {
      if (!closed) blip(ctx, up);
    },
    openMic,
    close() {
      if (closed) return;
      closed = true;
      stopPlayback();
      mic?.destroy();
      mic = null;
      out.disconnect();
      void ctx.close().catch(() => {});
    },
  };
}
