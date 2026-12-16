// Fila pura de turnos (adaptada do createTurnRunner do Business Result): um pedido por vez, na ordem.
// Diferenças: (1) "preempt" (barge-in / fala disso agora) cancela o turno atual na hora, exceto um turno
// de áudio que ainda não devolveu o `heard` — esse segue só até a transcrição (para a fala da criança não se
// perder) e é abortado em seguida; (2) uma tentativa automática depois de falha de rede/provedor.
import type { Acao, Estagio, LiveEvent } from "@/lib/types";
import { MSG_CAIU } from "./ndjson";

export type JobBase = {
  kind: Acao;
  /** Transcrição já recebida (heard). undefined = ainda não chegou. */
  heard?: string;
  /** Superado por outro pedido: não toca nada; só espera o heard (se for turno/texto) e é abortado. */
  silenced: boolean;
  aborted: boolean;
};

export type JobError = { stage: Estagio; message: string };

export type RunnerOpts<J extends JobBase> = {
  /** Abre o fluxo do pedido. attempt 0 = primeira vez; 1 = reconexão. */
  start(job: J, attempt: number, signal: AbortSignal): AsyncIterable<LiveEvent>;
  /** heard, reply, audio, tool, tts-fallback (de turnos silenciados, só o heard). */
  onEvent(job: J, ev: LiveEvent): void;
  /** O fluxo terminou com `end`. */
  onEnd(job: J): void;
  /** Abortado (superado ou fila limpa). Não dispara depois de close(). */
  onCancel(job: J): void;
  /** Vai tentar de novo depois de retryDelayMs (reconexão). */
  onRetrying(job: J, err: JobError): void;
  /** O primeiro evento da nova tentativa chegou. */
  onRecovered(job: J): void;
  /** Falhou de vez (sem mais tentativas). A fila é limpa (onCancel de cada um) depois disso. */
  onFail(job: J, err: JobError): void;
  /** A fila esvaziou. */
  onIdle(): void;
  shouldRetry(job: J, err: JobError): boolean;
  retryDelayMs: number;
  sleep(ms: number): Promise<void>;
};

type Outcome = { kind: "end" } | { kind: "error"; err: JobError } | { kind: "aborted" };

/** Precisa esperar a transcrição antes de poder ser abortado sem perder a fala? */
export const needsHeard = (j: JobBase) => (j.kind === "turno" || j.kind === "texto") && j.heard === undefined;

export function createTurnRunner<J extends JobBase>(o: RunnerOpts<J>) {
  const queue: J[] = [];
  let current: J | null = null;
  let running = false;
  let closed = false;
  const ctl = new WeakMap<J, { ac: AbortController | null; wake: () => void; woke: Promise<void> }>();

  function control(job: J) {
    let c = ctl.get(job);
    if (!c) {
      let wake = () => {};
      const woke = new Promise<void>((r) => (wake = r));
      c = { ac: null, wake, woke };
      ctl.set(job, c);
    }
    return c;
  }

  function abort(job: J, notify = true) {
    if (job.aborted) return;
    job.aborted = true;
    const c = control(job);
    c.ac?.abort();
    c.wake();
    const i = queue.indexOf(job);
    if (i >= 0) queue.splice(i, 1);
    if (notify && !closed) o.onCancel(job);
  }

  function supersede(job: J) {
    if (job.aborted) return;
    if (needsHeard(job)) job.silenced = true;
    else abort(job);
  }

  async function consume(job: J, attempt: number, signal: AbortSignal): Promise<Outcome> {
    let first = true;
    try {
      for await (const ev of o.start(job, attempt, signal)) {
        if (job.aborted || closed) return { kind: "aborted" };
        if (attempt > 0 && first) {
          first = false;
          o.onRecovered(job);
          if (job.aborted || closed) return { kind: "aborted" };
        }
        if (ev.t === "error") return { kind: "error", err: { stage: ev.stage, message: ev.message } };
        if (ev.t === "end") return { kind: "end" };
        if (ev.t === "heard") {
          job.heard = ev.text;
          o.onEvent(job, ev);
          if (job.silenced) {
            abort(job);
            return { kind: "aborted" };
          }
        } else if (!job.silenced) o.onEvent(job, ev);
        if (job.aborted || closed) return { kind: "aborted" };
      }
    } catch {
      if (job.aborted || closed) return { kind: "aborted" };
      return { kind: "error", err: { stage: "rede", message: MSG_CAIU } };
    }
    if (job.aborted || closed) return { kind: "aborted" };
    return { kind: "error", err: { stage: "rede", message: MSG_CAIU } };
  }

  async function runJob(job: J) {
    const c = control(job);
    const abortedP = c.woke.then((): Outcome => ({ kind: "aborted" }));
    for (let attempt = 0; attempt < 2; attempt++) {
      c.ac = new AbortController();
      const out = await Promise.race([consume(job, attempt, c.ac.signal), abortedP]);
      if (job.aborted || closed || out.kind === "aborted") return;
      if (out.kind === "end") {
        o.onEnd(job);
        return;
      }
      if (attempt === 0 && o.shouldRetry(job, out.err)) {
        o.onRetrying(job, out.err);
        await Promise.race([o.sleep(o.retryDelayMs), c.woke]);
        if (job.aborted || closed) return;
        continue;
      }
      o.onFail(job, out.err);
      for (const q of [...queue]) abort(q);
      return;
    }
  }

  async function drive() {
    running = true;
    while (!closed && queue.length) {
      const job = queue.shift()!;
      if (job.aborted) continue;
      current = job;
      await runJob(job);
      current = null;
    }
    running = false;
    if (!closed) o.onIdle();
  }

  const kick = () => {
    if (!running && !closed) void drive();
  };

  return {
    /** Entra no fim da fila (não interrompe). */
    push(job: J) {
      if (closed) return;
      queue.push(job);
      kick();
    },
    /** Supera o atual e os da fila (ver supersede) e entra no fim. */
    preempt(job: J) {
      if (closed) return;
      for (const q of [...queue]) supersede(q);
      if (current) supersede(current);
      queue.push(job);
      kick();
    },
    /** Supera o atual (barge-in sem fala nova ainda). */
    supersedeCurrent() {
      if (current) supersede(current);
    },
    /** Aborta o atual e a fila (com onCancel), mas continua aceitando pedidos. */
    clear() {
      for (const q of [...queue]) abort(q);
      if (current) abort(current);
    },
    busy: () => running,
    current: () => current,
    pending: () => queue.length,
    /** Fecha para sempre: aborta tudo, sem callbacks. */
    close() {
      if (closed) return;
      closed = true;
      if (current) abort(current, false);
      for (const q of [...queue]) abort(q, false);
      queue.length = 0;
      current = null;
    },
  };
}

export type TurnRunner<J extends JobBase> = ReturnType<typeof createTurnRunner<J>>;
