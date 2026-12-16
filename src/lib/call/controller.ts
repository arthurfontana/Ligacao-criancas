// Controlador da ligação (navegador): orquestra sessão, toque, saudação, VAD, turnos, voz, interrupção,
// ferramentas, tempo máximo, reconexão e desligar. Orquestração portada do LiveOverlay do Business Result.
// Dependências injetáveis (transporte, motor de áudio, voz do aparelho, relógio, ambiente) para os testes.
import type { Fala, LiveEvent, TurnoMeta } from "@/lib/types";
import type {
  CallController,
  CallError,
  CallErrorKind,
  CallOptions,
  CallState,
  EndReason,
  TranscriptItem,
} from "./api";
import type { DeviceVoice } from "./device-voice";
import { shouldInterrupt, type AudioEngine, type EngineCallbacks, type Mic, type MicCallbacks } from "./engine";
import { ApiError, MSG_REDE } from "./ndjson";
import { RING_GAP_MS } from "./sounds";
import { limitarNotas, MAX_NOTAS, type CallTransport } from "./transport";
import { createTurnRunner, type JobBase, type JobError } from "./turns";
import type { CallEnv } from "./wakelock";

export type Clock = {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
};

export type CallDeps = {
  transport: CallTransport;
  /** Chamado de forma SÍNCRONA no começo de prepare()/startRinging() (gesto do usuário). */
  createAudio(cb: EngineCallbacks): AudioEngine;
  device: DeviceVoice;
  clock: Clock;
  env: CallEnv;
};

// ---- Textos e tempos ----
export const GOODBYE_INSTR =
  "Despeça-se agora com muito carinho, deseje feliz Natal (ou uma boa noite, se não for o Papai Noel) e chame a ferramenta encerrar_ligacao.";
export const REPEAT_INSTR = "A criança falou, mas não deu para entender: peça com carinho para ela repetir.";
export const RECONNECT_DELAY_MS = 1500;
export const CLOSE_DELAY_MS = 1600;
export const ANSWER_DELAY_MS = 350; // deixa o "blip" de atender soar antes da saudação
export const HARD_STOP_EXTRA_MS = 30_000;
export const EMPTY_LONG_MS = 1200;
const LOG_MAX = 400;

type Seg = { id: number; text: string; audio: boolean; device: boolean; started: boolean };

type Job = JobBase & {
  id: number;
  wav?: Uint8Array;
  wavMs?: number;
  texto?: string;
  instrucao?: string;
  paisCommitted?: boolean;
  base?: Fala[];
  segs: Seg[];
  fallback: boolean;
  encerrar: boolean;
  ended: boolean;
  cut: boolean;
  trId?: number;
  histIdx?: number;
  t0: number;
  tReply?: number;
  tAudio?: number;
};

type Held = { kind: "a"; seg: Seg; pcm: string } | { kind: "d"; seg: Seg };

const nomeDe = (o: CallOptions) => (o.cfg.personagem.tipo === "foto" ? o.cfg.personagem.nome : "O Papai Noel");

function initialState(): CallState {
  return {
    phase: "idle",
    mode: "pausado",
    startedAt: null,
    endedAt: null,
    muted: false,
    transcript: [],
    caption: "",
    pedidos: [],
    notas: [],
    error: null,
    reconnecting: false,
    greetingReady: false,
    deviceVoice: false,
    maxMinutos: 10,
    endReason: null,
  };
}

export function createCallController(opts: CallOptions, deps: CallDeps): CallController {
  const { transport, device, clock, env } = deps;
  const listeners = new Set<(s: CallState) => void>();
  let st: CallState = initialState();
  const lines: string[] = [];

  // ---- Estado interno ----
  let closed = false;
  let audio: AudioEngine | null = null;
  let mic: Mic | null = null;
  let token: string | null = null;
  let voz = opts.voz;
  let maxMs = 10 * 60_000;
  let prepareP: Promise<void> | null = null;
  let prepareAc: AbortController | null = null;
  let answered = false; // a criança tocou em Atender
  let wantAnswer = false; // Atender antes de o prepare terminar
  let outputOpen = false; // a saída já toca (depois do blip de atender); antes disso, guarda
  let held: Held[] = [];
  let deviceQ: Seg[] = [];
  let devBusy = false;
  let outJob: Job | null = null; // pedido cuja resposta está saindo (ou saiu por último)
  let visible = true;
  let speechStartAudible = false;
  let interruptedThisSpeech = false;
  let emptyCount = 0;
  let asrErrors = 0;
  let closingPending = false;
  let goodbyeDone = false;
  let goodbyePending = false;
  let ringing = false;
  let ringTimer: unknown = null;
  let releaseWake: (() => void) | null = null;
  let unsubVis: (() => void) | null = null;
  let errorSource: "prepare" | "job" | null = null;
  let failedJob: Job | null = null;
  let jobSeq = 0;
  let segSeq = 0;
  let trSeq = 0;
  const history: Fala[] = [];
  const segs = new Map<number, Seg>();
  const timers = new Set<unknown>();
  const t00 = clock.now();

  // ---- Utilidades ----
  function log(s: string) {
    const ms = clock.now() - t00;
    lines.push(`[${(ms / 1000).toFixed(2).padStart(7)} s] ${s}`);
    if (lines.length > LOG_MAX) lines.splice(0, lines.length - LOG_MAX);
  }

  function later(ms: number, fn: () => void): unknown {
    const id = clock.setTimeout(() => {
      timers.delete(id);
      if (!closed) fn();
    }, ms);
    timers.add(id);
    return id;
  }
  function cancelTimer(id: unknown) {
    if (id == null) return;
    clock.clearTimeout(id);
    timers.delete(id);
  }

  const audible = () => !!audio?.playing() || devBusy;
  const streaming = () =>
    outputOpen && !!outJob && !outJob.ended && !outJob.aborted && !outJob.silenced && outJob.segs.length > 0;
  const talking = () => audible() || deviceQ.length > 0 || streaming();

  function computeMode(s: CallState): CallState["mode"] {
    if (s.phase !== "conectado") return "pausado";
    if (s.error || !visible) return "pausado";
    if (talking()) return "falando";
    if (runner.busy() || !outputOpen) return "pensando";
    if (s.muted) return "pausado";
    return "ouvindo";
  }

  function syncMic() {
    if (!mic) return;
    const want = outputOpen && st.phase === "conectado" && !st.muted && !st.error && visible && !closed;
    if (want && !mic.listening()) mic.resume();
    else if (!want && mic.listening()) mic.pause();
  }

  /** Aplica mudanças, recalcula o modo, sincroniza o microfone e avisa quem assina (se mudou algo). */
  function update(p: Partial<CallState> = {}) {
    const next = { ...st, ...p };
    next.mode = computeMode(next);
    const changed = (Object.keys(next) as (keyof CallState)[]).some((k) => next[k] !== st[k]);
    st = next;
    if (!closed) syncMic();
    if (!changed) return;
    for (const fn of [...listeners]) {
      try {
        fn(st);
      } catch {
        /* um assinante com erro não derruba a ligação */
      }
    }
  }

  // ---- Transcrição ----
  function addTr(role: TranscriptItem["role"], text: string): number {
    const item: TranscriptItem = { id: ++trSeq, role, text };
    st = { ...st, transcript: [...st.transcript, item] };
    return item.id;
  }
  function editTr(id: number, fn: (i: TranscriptItem) => TranscriptItem) {
    st = { ...st, transcript: st.transcript.map((i) => (i.id === id ? fn(i) : i)) };
  }
  function insertTrAfter(id: number, role: TranscriptItem["role"], text: string, unheard: boolean) {
    const item: TranscriptItem = { id: ++trSeq, role, text, ...(unheard ? { unheard: true } : {}) };
    const i = st.transcript.findIndex((x) => x.id === id);
    const arr = [...st.transcript];
    arr.splice(i < 0 ? arr.length : i + 1, 0, item);
    st = { ...st, transcript: arr };
  }

  const joinSegs = (list: Seg[]) =>
    list
      .map((s) => s.text)
      .filter(Boolean)
      .join(" ");

  // ---- Erros ----
  function callError(kind: CallErrorKind, message: string): CallError {
    const retryable = kind === "provedor" || kind === "rede" || kind === "microfone";
    return { kind, message, retryable };
  }

  function errorForJob(job: Job, e: JobError): CallError {
    if (e.stage === "auth" || e.stage === "limite") return callError("limite", e.message);
    if (job.kind === "abertura") {
      const msg = e.stage === "rede" ? MSG_REDE : `${nomeDe(opts)} não conseguiu atender agora. Tente de novo em instantes.`;
      return callError("provedor", msg);
    }
    if (e.stage === "rede") return callError("rede", e.message || MSG_REDE);
    return callError("provedor", e.message);
  }

  // ---- Saída (voz do servidor e voz do aparelho) ----
  function segStarted(seg: Seg) {
    if (closed || seg.started) return;
    seg.started = true;
    update({ caption: seg.text });
  }

  function sinkAudio(seg: Seg, pcm: string) {
    if (!outputOpen) held.push({ kind: "a", seg, pcm });
    else audio?.enqueue(pcm, seg.id);
  }
  function sinkDevice(seg: Seg) {
    if (seg.device) return;
    seg.device = true;
    if (!outputOpen) held.push({ kind: "d", seg });
    else {
      deviceQ.push(seg);
      drainDevice();
    }
  }

  function drainDevice() {
    if (closed || !outputOpen || devBusy || audio?.playing()) return;
    const seg = deviceQ.shift();
    if (!seg) return;
    devBusy = true;
    device.speak(seg.text, {
      tom: opts.tom,
      onStart: () => segStarted(seg),
      onEnd: () => {
        if (closed) return;
        segStarted(seg); // terminou sem onstart (alguns navegadores): conta como ouvida
        devBusy = false;
        drainDevice();
        update();
        checkTalkDone();
      },
    });
    update();
  }

  /** A parte da resposta que não tocou fica cinza na transcrição e sai do histórico. */
  function cutJob(job: Job) {
    if (job.cut) return;
    job.cut = true;
    const heard = job.segs.filter((s) => s.started);
    const unheard = job.segs.filter((s) => !s.started);
    if (!unheard.length || job.trId === undefined) return;
    const heardText = joinSegs(heard);
    if (!heardText) editTr(job.trId, (i) => ({ ...i, unheard: true }));
    else {
      editTr(job.trId, (i) => ({ ...i, text: heardText }));
      insertTrAfter(job.trId, "assistant", joinSegs(unheard), true);
    }
    if (job.histIdx !== undefined) {
      if (heardText) history[job.histIdx] = { role: "assistant", content: heardText };
      else if (job.histIdx === history.length - 1) {
        history.pop();
        job.histIdx = undefined;
      }
    }
  }

  /** Para tudo o que está saindo (barge-in, fala disso agora, reconexão, erro, desligar). */
  function stopOutput(why: string) {
    const had = talking() || held.length > 0;
    audio?.stopPlayback();
    if (devBusy || deviceQ.length) device.cancel();
    devBusy = false;
    deviceQ = [];
    held = [];
    if (outJob && outJob.segs.length) cutJob(outJob);
    if (had) log(`saída parada (${why})`);
    st = { ...st, caption: "" };
  }

  function checkTalkDone() {
    if (closed || talking()) return;
    if (st.caption) update({ caption: "" });
    if (closingPending && st.phase === "conectado") beginClosing();
    else if (goodbyePending && !runner.busy()) autoGoodbye();
  }

  // ---- Pedidos ----
  function newJob(kind: Job["kind"], extra: Partial<Job> = {}): Job {
    return {
      id: ++jobSeq,
      kind,
      silenced: false,
      aborted: false,
      segs: [],
      fallback: false,
      encerrar: false,
      ended: false,
      cut: false,
      t0: clock.now(),
      ...extra,
    };
  }

  async function* noEvents(): AsyncGenerator<LiveEvent> {
    yield { t: "end" };
  }

  function buildMeta(job: Job): { meta: TurnoMeta; wav: Uint8Array | null } | null {
    const base = job.base ?? [];
    const meta: TurnoMeta = {
      action: job.kind,
      token: token ?? "",
      cfg: opts.cfg,
      voz,
      messages: base,
      ...(st.notas.length ? { notas: limitarNotas(st.notas) } : {}),
    };
    switch (job.kind) {
      case "abertura":
        return { meta: { ...meta, messages: [] }, wav: null };
      case "turno":
        if (job.heard === undefined) return { meta, wav: job.wav ?? null };
        if (!job.heard.trim()) return null; // já se sabe que não entendeu: nada a responder
        return { meta: { ...meta, action: "responder", messages: [...base, { role: "user", content: job.heard }] }, wav: null };
      case "texto":
        if (job.heard === undefined) return { meta: { ...meta, texto: job.texto ?? "" }, wav: null };
        return {
          meta: { ...meta, action: "responder", messages: [...base, { role: "user", content: job.heard || job.texto || "" }] },
          wav: null,
        };
      case "responder":
        return { meta: { ...meta, ...(job.instrucao ? { instrucao: job.instrucao } : {}) }, wav: null };
    }
  }

  function startJob(job: Job, attempt: number, signal: AbortSignal): AsyncIterable<LiveEvent> {
    if (attempt === 0) {
      job.base = history.slice();
      if (job.instrucao && !job.paisCommitted) {
        history.push({ role: "pais", content: job.instrucao });
        job.paisCommitted = true;
      }
    }
    job.t0 = clock.now();
    job.tReply = job.tAudio = undefined;
    const built = buildMeta(job);
    log(`pedido #${job.id} ${job.kind}${attempt ? " (nova tentativa)" : ""}${job.wavMs ? `, fala de ${Math.round(job.wavMs)} ms` : ""}`);
    if (!built) return noEvents();
    return transport.turno(built.meta, built.wav, signal);
  }

  function onEvent(job: Job, ev: LiveEvent) {
    if (closed) return;
    const dt = () => Math.round(clock.now() - job.t0);
    switch (ev.t) {
      case "heard": {
        const text = ev.text.trim();
        log(`#${job.id} ouviu ${text.length} caracteres em ${dt()} ms`);
        if (text) {
          emptyCount = 0;
          asrErrors = 0;
          history.push({ role: "user", content: text });
          if (job.kind === "turno") addTr("user", text);
          update();
        } else if (job.kind === "turno" && (job.wavMs ?? 0) > EMPTY_LONG_MS) {
          emptyCount++;
          if (emptyCount >= 2) {
            emptyCount = 0;
            log("duas falas sem entender: pedindo para repetir");
            addTr("aviso", "Não deu para entender a criança: pedindo para ela repetir.");
            runner.push(newJob("responder", { instrucao: REPEAT_INSTR }));
            update();
          }
        }
        return;
      }
      case "reply": {
        const text = ev.text.trim();
        if (!text) return;
        if (job.tReply === undefined) {
          job.tReply = clock.now();
          log(`#${job.id} 1ª frase em ${dt()} ms`);
        }
        const seg: Seg = { id: ++segSeq, text, audio: false, device: false, started: false };
        segs.set(seg.id, seg);
        job.segs.push(seg);
        if (outJob !== job) outJob = job;
        if (job.trId === undefined) job.trId = addTr("assistant", text);
        else editTr(job.trId, (i) => ({ ...i, text: `${i.text} ${text}` }));
        if (job.fallback) sinkDevice(seg);
        if (job.kind === "abertura" && job.fallback) st = { ...st, greetingReady: true };
        update();
        return;
      }
      case "audio": {
        let seg = job.segs.at(-1);
        if (!seg) {
          seg = { id: ++segSeq, text: "", audio: false, device: false, started: false };
          segs.set(seg.id, seg);
          job.segs.push(seg);
          outJob = job;
        }
        if (seg.device) return; // essa frase já foi para a voz do aparelho
        if (job.tAudio === undefined) {
          job.tAudio = clock.now();
          log(`#${job.id} 1º áudio em ${dt()} ms`);
        }
        seg.audio = true;
        sinkAudio(seg, ev.pcm);
        update({
          ...(job.kind === "abertura" ? { greetingReady: true } : {}),
          ...(st.deviceVoice ? { deviceVoice: false } : {}),
        });
        return;
      }
      case "tts-fallback": {
        log(`#${job.id} voz do servidor falhou: usando a voz do aparelho`);
        job.fallback = true;
        for (const s of job.segs) if (!s.audio) sinkDevice(s);
        update({ deviceVoice: true, ...(job.kind === "abertura" && job.segs.length ? { greetingReady: true } : {}) });
        return;
      }
      case "tool": {
        if (ev.name === "anotar_pedido") {
          const d = ev.descricao.trim();
          log(`#${job.id} pedido anotado`);
          if (d && !st.pedidos.includes(d)) update({ pedidos: [...st.pedidos, d] });
        } else if (ev.name === "encerrar_ligacao") {
          log(`#${job.id} personagem pediu para encerrar`);
          job.encerrar = true;
        }
        return;
      }
      default:
        return;
    }
  }

  function commitReply(job: Job, onlyHeard: boolean) {
    const list = onlyHeard ? job.segs.filter((s) => s.started) : job.segs;
    const text = joinSegs(list);
    if (text && job.histIdx === undefined) {
      history.push({ role: "assistant", content: text });
      job.histIdx = history.length - 1;
    }
  }

  const runner = createTurnRunner<Job>({
    start: startJob,
    onEvent,
    onEnd(job) {
      if (closed) return;
      job.ended = true;
      commitReply(job, job.cut);
      log(`#${job.id} fim em ${Math.round(clock.now() - job.t0)} ms`);
      const patch: Partial<CallState> = { reconnecting: false };
      if (job.kind === "abertura") patch.greetingReady = true;
      if (job.encerrar) closingPending = true;
      if (job.kind === "turno" && job.heard === "") asrErrors = 0;
      update(patch);
      checkTalkDone();
    },
    onCancel(job) {
      if (closed) return;
      job.ended = true;
      if (job.instrucao && !job.paisCommitted) {
        history.push({ role: "pais", content: job.instrucao });
        job.paisCommitted = true;
      }
      if (job.segs.length) {
        cutJob(job);
        commitReply(job, true);
      }
      update();
    },
    onRetrying(job, e) {
      if (closed) return;
      log(`#${job.id} falhou (${e.stage}): tentando de novo em ${RECONNECT_DELAY_MS} ms`);
      if (job === outJob || job.segs.length) stopOutput("reconexão");
      // A nova tentativa refaz a resposta do zero: a parcial fica só na transcrição.
      job.segs = [];
      job.trId = undefined;
      job.cut = false;
      job.fallback = false;
      update({ reconnecting: true });
    },
    onRecovered(job) {
      if (closed) return;
      log(`#${job.id} reconectou`);
      update({ reconnecting: false });
    },
    onFail(job, e) {
      if (closed) return;
      job.ended = true;
      if (job === outJob || job.segs.length) stopOutput("erro");
      log(`#${job.id} falhou de vez (${e.stage})`);
      if (e.stage === "asr" && job.kind === "turno") {
        // Transcrição falhou numa fala: segue ouvindo; só avisa os pais se repetir.
        asrErrors++;
        if (asrErrors < 2) {
          update({ reconnecting: false });
          return;
        }
        asrErrors = 0;
      }
      errorSource = "job";
      failedJob = job;
      update({ reconnecting: false, error: errorForJob(job, e) });
    },
    onIdle() {
      if (closed) return;
      update();
      checkTalkDone();
    },
    shouldRetry: (_job, e) => e.stage === "rede" || e.stage === "llm" || e.stage === "tts",
    retryDelayMs: RECONNECT_DELAY_MS,
    sleep: (ms) => new Promise<void>((r) => void later(ms, r)),
  });

  // ---- Microfone (VAD) ----
  const micCb: MicCallbacks = {
    onSpeechStart() {
      if (closed) return;
      speechStartAudible = audible();
      interruptedThisSpeech = false;
    },
    onSpeechProgress(ms) {
      if (closed || interruptedThisSpeech) return;
      if (shouldInterrupt({ audible: audible(), bargeIn: opts.interromper, speechMs: ms })) {
        interruptedThisSpeech = true;
        log(`interrompido pela criança depois de ${Math.round(ms)} ms de fala`);
        stopOutput("interrupção");
        runner.supersedeCurrent();
        update();
      }
    },
    onMisfire() {
      /* fala curta demais: nada a fazer */
    },
    onSpeech(wav, ms) {
      if (closed || !outputOpen || st.phase !== "conectado") return;
      // Eco: começou e terminou com o personagem falando, sem interromper. Uma fala que começou antes da voz
      // (ex.: durante "pensando") nunca se perde.
      if (audible() && speechStartAudible && !interruptedThisSpeech) {
        log(`fala de ${Math.round(ms)} ms descartada (eco)`);
        return;
      }
      if (talking()) stopOutput("fala nova");
      runner.preempt(newJob("turno", { wav, wavMs: ms }));
      update();
    },
  };

  // ---- Sons ----
  function ensureAudio(): AudioEngine | null {
    if (audio) return audio;
    try {
      audio = deps.createAudio({
        onSegmentStart(id) {
          const seg = segs.get(id);
          if (seg) segStarted(seg);
        },
        onIdle() {
          if (closed) return;
          drainDevice();
          update();
          checkTalkDone();
        },
        log,
      });
      audio.setRate(opts.tom);
    } catch (e) {
      log(`áudio indisponível: ${(e as Error)?.message ?? e}`);
      audio = null;
    }
    return audio;
  }

  function ringStep() {
    if (!ringing || closed || !audio) return;
    const ms = audio.ringOnce();
    env.vibrate([300, 200, 300]);
    ringTimer = later(ms + RING_GAP_MS, ringStep);
  }

  // ---- Preparar / atender ----
  function failPrepare(err: CallError): never {
    log(`preparo falhou: ${err.kind}`);
    ringing = false;
    cancelTimer(ringTimer);
    runner.clear();
    mic?.destroy();
    mic = null;
    token = null;
    errorSource = "prepare";
    update({ phase: "idle", error: err });
    throw err;
  }

  function sessionError(e: unknown): CallError {
    if (e instanceof ApiError) {
      if (e.status === 401 || e.status === 403) return callError("codigo", e.message || "Código de acesso incorreto.");
      if (e.status === 429) return callError("limite", e.message);
      if (e.status === 500) return callError("config", e.message);
      if (e.status === 0) return callError("rede", e.message);
      return callError("provedor", e.message);
    }
    return callError("rede", MSG_REDE);
  }

  function micError(e: unknown): CallError {
    const name = (e as { name?: string } | null)?.name ?? "";
    if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError")
      return callError(
        "microfone",
        "O microfone está bloqueado. Libere o microfone para este site (na área dos pais ou nas configurações do navegador) e tente de novo.",
      );
    if (name === "NotFoundError" || name === "OverconstrainedError" || name === "NotReadableError")
      return callError("microfone", "Não consegui usar o microfone deste aparelho. Feche outros apps que usam o microfone e tente de novo.");
    return callError("rede", "Não consegui preparar o ouvido da ligação (detector de voz). Verifique a internet e tente de novo.");
  }

  async function doPrepare(): Promise<void> {
    const a = audio!;
    prepareAc = new AbortController();
    const signal = prepareAc.signal;
    const t0 = clock.now();
    log("preparando: pedindo a sessão");
    let ses;
    try {
      ses = await transport.sessao({ codigo: opts.codigo, cfg: opts.cfg, voz: opts.voz }, signal);
    } catch (e) {
      if (closed) return;
      failPrepare(sessionError(e));
    }
    if (closed) return;
    token = ses.token;
    voz = ses.voz || opts.voz;
    maxMs = Math.max(6_000, ses.maxMinutos * 60_000);
    log(`sessão aceita em ${Math.round(clock.now() - t0)} ms (máximo ${ses.maxMinutos} min)`);
    update({ maxMinutos: ses.maxMinutos });

    // A saudação é pedida já (enquanto toca) e fica guardada até o Atender.
    runner.push(newJob("abertura"));

    const t1 = clock.now();
    try {
      const m = await a.openMic(micCb, { silencioMs: opts.silencioMs });
      if (closed) {
        m.destroy();
        return;
      }
      mic = m;
    } catch (e) {
      if (closed) return;
      failPrepare(micError(e));
    }
    log(`microfone e VAD prontos em ${Math.round(clock.now() - t1)} ms`);
    update({ phase: "tocando" });
    if (wantAnswer) doAnswer();
  }

  function doAnswer() {
    if (closed || answered) return;
    answered = true;
    audio?.blip(true);
    const now = clock.now();
    log("atendeu");
    update({ phase: "conectado", startedAt: now });

    later(ANSWER_DELAY_MS, openOutput);

    // Tempo máximo: despedida automática e corte de segurança.
    const warnAt = maxMs - Math.min(60_000, maxMs / 2);
    later(warnAt, () => {
      log("tempo quase no fim: despedida automática");
      autoGoodbye();
    });
    later(maxMs + HARD_STOP_EXTRA_MS, () => {
      log("tempo máximo: desligando");
      hangup("tempo");
    });

    // Tela acesa (de novo ao voltar a ficar visível) e microfone pausado com a aba escondida.
    acquireWake();
    unsubVis = env.onVisibility((v) => {
      if (closed) return;
      visible = v;
      log(v ? "aba visível" : "aba escondida");
      if (v) acquireWake();
      update();
    });
  }

  function openOutput() {
    if (closed || outputOpen) return;
    outputOpen = true;
    const items = held;
    held = [];
    for (const h of items) {
      if (h.kind === "a") audio?.enqueue(h.pcm, h.seg.id);
      else deviceQ.push(h.seg);
    }
    drainDevice();
    update();
    checkTalkDone();
  }

  function acquireWake() {
    void env.wakeLock().then((rel) => {
      if (!rel) return;
      if (closed) return rel();
      releaseWake?.();
      releaseWake = rel;
    });
  }

  function beginClosing() {
    if (closed || st.phase !== "conectado") return;
    closingPending = false;
    log("encerrando (despedida terminou)");
    update({ phase: "encerrando" });
    later(CLOSE_DELAY_MS, () => hangup("personagem"));
  }

  function autoGoodbye() {
    if (closed || goodbyeDone || st.phase !== "conectado") return;
    if (talking() || runner.busy()) {
      goodbyePending = true;
      return;
    }
    goodbyePending = false;
    goodbyeDone = true;
    addTr("aviso", "Tempo quase no fim: pedindo para o personagem se despedir.");
    runner.push(newJob("responder", { instrucao: GOODBYE_INSTR }));
    update();
  }

  function sayNowImpl(instrucao: string, role: TranscriptItem["role"]) {
    const text = instrucao.trim().slice(0, 500);
    if (closed || !text) return;
    addTr(role, text);
    stopOutput("instrução dos pais");
    runner.preempt(newJob("responder", { instrucao: text }));
    update();
  }

  function hangup(reason: EndReason = "crianca") {
    if (closed) return;
    log(`desligou (${reason})`);
    closed = true;
    ringing = false;
    prepareAc?.abort();
    runner.close();
    transport.fechar();
    try {
      audio?.stopPlayback();
    } catch {
      /* ok */
    }
    device.cancel();
    devBusy = false;
    deviceQ = [];
    held = [];
    mic?.destroy();
    mic = null;
    audio?.close();
    for (const id of [...timers]) clock.clearTimeout(id);
    timers.clear();
    releaseWake?.();
    releaseWake = null;
    unsubVis?.();
    unsubVis = null;
    env.vibrate(0);
    const next: CallState = {
      ...st,
      phase: "encerrada",
      mode: "pausado",
      endedAt: clock.now(),
      endReason: reason,
      caption: "",
      reconnecting: false,
    };
    st = next;
    for (const fn of [...listeners]) {
      try {
        fn(st);
      } catch {
        /* ok */
      }
    }
  }

  // ---- API pública ----
  const ctl: CallController = {
    getState: () => st,
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },

    prepare() {
      if (closed) return Promise.resolve();
      if (prepareP) return prepareP;
      if (st.phase !== "idle") return Promise.resolve();
      // Síncrono, dentro do toque: AudioContext e desbloqueio da voz do aparelho.
      if (!env.supported()) {
        const err = callError(
          "suporte",
          "Este navegador não tem o que a ligação precisa (microfone e áudio). Use o Chrome no Android ou o Safari no iPhone, atualizados.",
        );
        errorSource = "prepare";
        update({ error: err });
        return Promise.reject(err);
      }
      const a = ensureAudio();
      if (!a) {
        const err = callError("suporte", "O áudio deste navegador não está disponível. Atualize o navegador e tente de novo.");
        errorSource = "prepare";
        update({ error: err });
        return Promise.reject(err);
      }
      a.resume();
      device.unlock();
      errorSource = null;
      update({ phase: "preparando", error: null });
      const p = doPrepare().finally(() => {
        if (prepareP === p) prepareP = null;
      });
      prepareP = p;
      return p;
    },

    startRinging() {
      if (closed || ringing || answered) return;
      const a = ensureAudio();
      if (!a) return;
      a.resume();
      ringing = true;
      log("tocando");
      ringStep();
    },
    stopRinging() {
      if (!ringing) return;
      ringing = false;
      cancelTimer(ringTimer);
      ringTimer = null;
      env.vibrate(0);
    },

    answer() {
      if (closed || answered) return;
      audio?.resume(); // toque da criança: retoma o áudio se o navegador suspendeu
      device.unlock();
      ctl.stopRinging();
      if (st.phase === "tocando") doAnswer();
      else wantAnswer = true; // ainda preparando: atende assim que ficar pronto
    },
    decline() {
      hangup("recusou");
    },
    hangup,
    setMuted(muted) {
      if (closed) return;
      log(muted ? "mudo" : "mudo desligado");
      update({ muted });
    },

    sayNow(instrucao) {
      sayNowImpl(instrucao, "pais");
    },
    addNote(instrucao) {
      const text = instrucao.trim().slice(0, 500);
      if (closed || !text) return;
      addTr("pais", text);
      const notas = [...st.notas, text].slice(-MAX_NOTAS);
      update({ notas });
    },
    askGoodbye() {
      goodbyeDone = true;
      goodbyePending = false;
      sayNowImpl(GOODBYE_INSTR, "pais");
    },
    typeForChild(texto) {
      const text = texto.trim().slice(0, 500);
      if (closed || !text) return;
      addTr("pais", text);
      stopOutput("digitado pelos pais");
      runner.preempt(newJob("texto", { texto: text }));
      update();
    },
    retry() {
      if (closed) return;
      const err = st.error;
      if (!err || !err.retryable) return;
      log(`tentar de novo (${err.kind})`);
      if (errorSource === "prepare") {
        update({ error: null });
        void ctl.prepare().catch(() => {});
        return;
      }
      const f = failedJob;
      failedJob = null;
      errorSource = null;
      update({ error: null });
      if (!f) return;
      // Refaz o pedido com o histórico atual (a fala ouvida e as instruções já estão nele).
      let job: Job;
      if (f.kind === "abertura") job = newJob("abertura");
      else if (f.kind === "turno" && f.heard === undefined) job = newJob("turno", { wav: f.wav, wavMs: f.wavMs });
      else if (f.kind === "texto" && f.heard === undefined) job = newJob("texto", { texto: f.texto });
      else job = newJob("responder", { paisCommitted: true });
      runner.push(job);
      update();
    },

    outputLevel: () => (audio && outputOpen && !closed ? audio.level() : 0),
    deviceSpeaking: () => devBusy && !closed,
    durationMs: () => (st.startedAt ? (st.endedAt ?? clock.now()) - st.startedAt : 0),
    async fetchSummary() {
      if (!token) throw new Error("A ligação não chegou a começar.");
      try {
        const r = await transport.resumo({ token, cfg: opts.cfg, messages: history.slice(), pedidos: st.pedidos });
        return r.resumo;
      } catch (e) {
        throw new Error(e instanceof Error && e.message ? e.message : "Não consegui preparar o resumo agora.");
      }
    },
    log: () => lines.slice(),
  };

  return ctl;
}
