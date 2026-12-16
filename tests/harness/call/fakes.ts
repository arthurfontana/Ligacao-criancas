// Dependências falsas do controlador da ligação (testes unitários em Node e harness).
import type { CallDeps, Clock } from "@/lib/call/controller";
import type { DeviceVoice } from "@/lib/call/device-voice";
import type { AudioEngine, EngineCallbacks, Mic, MicCallbacks } from "@/lib/call/engine";
import type { CallTransport } from "@/lib/call/transport";
import type { LiveEvent, SessaoPedido, SessaoResposta, TurnoMeta } from "@/lib/types";
import { encodeWav } from "@/lib/wav";

/** Fluxo controlado pelo teste: push/end/fail; termina em silêncio quando o sinal aborta. */
export function channel(signal?: AbortSignal) {
  const buf: LiveEvent[] = [];
  let done = false;
  let wake: (() => void) | null = null;
  const poke = () => {
    const w = wake;
    wake = null;
    w?.();
  };
  signal?.addEventListener("abort", () => {
    done = true;
    poke();
  });
  async function* iter(): AsyncGenerator<LiveEvent> {
    while (true) {
      if (signal?.aborted) return;
      if (buf.length) {
        yield buf.shift()!;
        continue;
      }
      if (done) return;
      await new Promise<void>((r) => (wake = r));
    }
  }
  return {
    iter: iter(),
    push(...evs: LiveEvent[]) {
      buf.push(...evs);
      poke();
    },
    /** Fecha o fluxo sem `end` (o consumidor vê como queda). */
    close() {
      done = true;
      poke();
    },
  };
}

export type TurnCall = { meta: TurnoMeta; wav: Uint8Array | null; signal?: AbortSignal; ch: ReturnType<typeof channel> };

export function fakeTransport() {
  const calls: TurnCall[] = [];
  const sessoes: SessaoPedido[] = [];
  let sessao: (p: SessaoPedido) => Promise<SessaoResposta> = async (p) => ({
    token: "tk-1",
    expiraEm: Date.now() + 3_600_000,
    maxMinutos: 10,
    voz: p.voz ?? "PT-BR.Diego",
  });
  let fechadas = 0;
  const resumos: unknown[] = [];
  const t: CallTransport & {
    calls: TurnCall[];
    sessoes: SessaoPedido[];
    setSessao(fn: typeof sessao): void;
    fechadas(): number;
    resumos: unknown[];
    last(): TurnCall;
  } = {
    calls,
    sessoes,
    resumos,
    setSessao: (fn) => (sessao = fn),
    fechadas: () => fechadas,
    last: () => calls[calls.length - 1],
    sessao(p) {
      sessoes.push(p);
      return sessao(p);
    },
    turno(meta, wav, signal) {
      const ch = channel(signal);
      calls.push({ meta, wav, signal, ch });
      return ch.iter;
    },
    async resumo(p) {
      resumos.push(p);
      return { resumo: "Resumo de teste." };
    },
    async vozes() {
      return { vozes: ["PT-BR.Diego"], padrao: "PT-BR.Diego" };
    },
    vozTeste() {
      return channel().iter;
    },
    fechar() {
      fechadas++;
    },
  };
  return t;
}

export function fakeMic() {
  let cb: MicCallbacks | null = null;
  const m = {
    listeningNow: false,
    destroyed: false,
    pauses: 0,
    resumes: 0,
    bind(c: MicCallbacks) {
      cb = c;
    },
    api: null as unknown as Mic,
    /** Simula uma fala completa: início, progresso e fim. */
    speak(ms: number, o: { progress?: number[]; endAudible?: () => void } = {}) {
      if (!cb || !m.listeningNow || m.destroyed) return;
      cb.onSpeechStart();
      for (const p of o.progress ?? [ms]) cb.onSpeechProgress(p);
      o.endAudible?.();
      cb.onSpeech(speechWav(ms), ms);
    },
    start() {
      if (cb && m.listeningNow && !m.destroyed) cb.onSpeechStart();
    },
    progress(ms: number) {
      if (cb && m.listeningNow && !m.destroyed) cb.onSpeechProgress(ms);
    },
    end(ms: number) {
      if (cb && m.listeningNow && !m.destroyed) cb.onSpeech(speechWav(ms), ms);
    },
  };
  m.api = {
    pause() {
      m.listeningNow = false;
      m.pauses++;
    },
    resume() {
      if (m.destroyed) return;
      m.listeningNow = true;
      m.resumes++;
    },
    listening: () => m.listeningNow,
    destroy() {
      m.destroyed = true;
      m.listeningNow = false;
    },
  };
  return m;
}

export function speechWav(ms: number): Uint8Array {
  return encodeWav(new Float32Array(Math.round((ms / 1000) * 16000)).fill(0.1), 16000);
}

export function fakeAudio(o: { micError?: unknown } = {}) {
  let cb: EngineCallbacks | null = null;
  const queue: { pcm: string; seg: number }[] = [];
  let currentSeg = -1;
  const mic = fakeMic();
  const a = {
    created: 0,
    closed: false,
    played: [] as { pcm: string; seg: number }[],
    stops: 0,
    rings: 0,
    blips: [] as boolean[],
    resumes: 0,
    rate: 1,
    mic,
    micOpened: false,
    queued: () => queue.length,
    /** Termina o pedaço que está tocando (o próximo começa). */
    finishChunk() {
      queue.shift();
      if (queue.length) startHead();
      else {
        currentSeg = -1;
        cb?.onIdle();
      }
    },
    /** Termina tudo o que está na fila. */
    finishAll() {
      while (queue.length) a.finishChunk();
    },
    engine: null as unknown as AudioEngine,
  };
  function startHead() {
    const h = queue[0];
    if (h && h.seg !== currentSeg) {
      currentSeg = h.seg;
      cb?.onSegmentStart(h.seg);
    }
  }
  a.engine = {
    state: () => (a.closed ? "closed" : "running"),
    resume: () => void a.resumes++,
    setRate: (t) => void (a.rate = t),
    enqueue(pcm, seg) {
      if (a.closed) return;
      a.played.push({ pcm, seg });
      queue.push({ pcm, seg });
      if (queue.length === 1) startHead();
    },
    stopPlayback() {
      queue.length = 0;
      currentSeg = -1;
      a.stops++;
    },
    playing: () => queue.length > 0,
    level: () => (queue.length ? 0.2 : 0),
    ringOnce() {
      a.rings++;
      return 2000;
    },
    blip: (up) => void a.blips.push(up),
    async openMic(mcb) {
      if (o.micError) throw o.micError;
      mic.bind(mcb);
      a.micOpened = true;
      return mic.api;
    },
    close() {
      a.closed = true;
      mic.api.destroy();
    },
  };
  const create = (c: EngineCallbacks) => {
    cb = c;
    a.created++;
    return a.engine;
  };
  return { ...a, create, get: () => a };
}

export function fakeDevice() {
  const items: { text: string; onStart?: () => void; onEnd?: () => void }[] = [];
  const d = {
    spoken: [] as string[],
    cancels: 0,
    unlocks: 0,
    finish() {
      const it = items.shift();
      it?.onEnd?.();
    },
    api: null as unknown as DeviceVoice,
  };
  d.api = {
    available: () => true,
    unlock: () => void d.unlocks++,
    speak(text, o) {
      d.spoken.push(text);
      items.push({ text, onStart: o.onStart, onEnd: o.onEnd });
      o.onStart?.();
    },
    cancel() {
      items.length = 0;
      d.cancels++;
    },
    speaking: () => items.length > 0,
  };
  return d;
}

export function fakeEnv() {
  let vis: ((v: boolean) => void) | null = null;
  const e = {
    vibrations: [] as (number | number[])[],
    locks: 0,
    released: 0,
    supported: true,
    setVisible(v: boolean) {
      vis?.(v);
    },
    api: {
      supported: () => e.supported,
      vibrate: (p: number | number[]) => void e.vibrations.push(p),
      wakeLock: async () => {
        e.locks++;
        return () => void e.released++;
      },
      onVisibility(fn: (v: boolean) => void) {
        vis = fn;
        return () => {
          vis = null;
        };
      },
    },
  };
  return e;
}

export const realTimers: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

/** Tudo falso, pronto para createCallController. */
export function fakeDeps(o: { micError?: unknown } = {}) {
  const transport = fakeTransport();
  const audio = fakeAudio(o);
  const device = fakeDevice();
  const env = fakeEnv();
  const deps: CallDeps = {
    transport,
    createAudio: audio.create,
    device: device.api,
    clock: realTimers,
    env: env.api,
  };
  return { deps, transport, audio: audio.get(), device, env };
}
