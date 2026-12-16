import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTurnRunner, type JobBase, type JobError } from "@/lib/call/turns";
import type { LiveEvent } from "@/lib/types";
import { channel } from "../harness/call/fakes";

type J = JobBase & { name: string };
const job = (name: string, kind: J["kind"] = "turno"): J => ({ name, kind, silenced: false, aborted: false });

function setup(o: { retry?: (e: JobError) => boolean } = {}) {
  const starts: { job: J; attempt: number; ch: ReturnType<typeof channel>; signal: AbortSignal }[] = [];
  const log: string[] = [];
  const r = createTurnRunner<J>({
    start(j, attempt, signal) {
      const ch = channel(signal);
      starts.push({ job: j, attempt, ch, signal });
      log.push(`start ${j.name}#${attempt}`);
      return ch.iter;
    },
    onEvent: (j, ev) => log.push(`${j.name} ${ev.t}${"text" in ev ? `:${ev.text}` : ""}`),
    onEnd: (j) => log.push(`end ${j.name}`),
    onCancel: (j) => log.push(`cancel ${j.name}`),
    onRetrying: (j) => log.push(`retrying ${j.name}`),
    onRecovered: (j) => log.push(`recovered ${j.name}`),
    onFail: (j, e) => log.push(`fail ${j.name} ${e.stage}`),
    onIdle: () => log.push("idle"),
    shouldRetry: (_j, e) => (o.retry ? o.retry(e) : e.stage === "rede"),
    retryDelayMs: 1500,
    sleep: (ms) => new Promise((res) => setTimeout(res, ms)),
  });
  return { r, starts, log };
}

const flush = () => vi.advanceTimersByTimeAsync(0);
const ev = (...e: LiveEvent[]) => e;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("createTurnRunner", () => {
  it("um pedido por vez, na ordem", async () => {
    const { r, starts, log } = setup();
    r.push(job("a"));
    r.push(job("b"));
    await flush();
    expect(starts).toHaveLength(1);
    starts[0].ch.push(...ev({ t: "heard", text: "oi" }, { t: "end" }));
    await flush();
    expect(starts).toHaveLength(2);
    starts[1].ch.push({ t: "end" });
    await flush();
    expect(log).toEqual(["start a#0", "a heard:oi", "end a", "start b#0", "end b", "idle"]);
    expect(r.busy()).toBe(false);
  });

  it("preempt aborta na hora um pedido que já tem heard", async () => {
    const { r, starts, log } = setup();
    r.push(job("a"));
    await flush();
    starts[0].ch.push({ t: "heard", text: "oi" }, { t: "reply", text: "Ho" });
    await flush();
    r.preempt(job("b"));
    await flush();
    expect(starts[0].signal.aborted).toBe(true);
    expect(log).toContain("cancel a");
    expect(starts[1].job.name).toBe("b");
  });

  it("preempt espera o heard de um turno de áudio e só então aborta (a fala não se perde)", async () => {
    const { r, starts, log } = setup();
    r.push(job("a"));
    await flush();
    r.preempt(job("b"));
    await flush();
    expect(starts).toHaveLength(1);
    expect(starts[0].job.silenced).toBe(true);
    starts[0].ch.push({ t: "heard", text: "primeira" }, { t: "reply", text: "não toca" });
    await flush();
    expect(log).toContain("a heard:primeira");
    expect(log).not.toContain("a reply:não toca");
    expect(starts[0].signal.aborted).toBe(true);
    expect(starts[1].job.name).toBe("b");
  });

  it("falha de rede: uma nova tentativa depois de 1,5 s", async () => {
    const { r, starts, log } = setup();
    r.push(job("a"));
    await flush();
    starts[0].ch.close(); // queda sem end
    await flush();
    expect(log).toContain("retrying a");
    await vi.advanceTimersByTimeAsync(1499);
    expect(starts).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(starts[1].attempt).toBe(1);
    starts[1].ch.push({ t: "end" });
    await flush();
    expect(log.slice(-3)).toEqual(["recovered a", "end a", "idle"]);
  });

  it("falhou de novo: onFail e a fila é limpa", async () => {
    const { r, starts, log } = setup();
    r.push(job("a"));
    r.push(job("b"));
    await flush();
    starts[0].ch.push({ t: "error", stage: "rede", message: "caiu" });
    await vi.advanceTimersByTimeAsync(1500);
    starts[1].ch.push({ t: "error", stage: "rede", message: "caiu" });
    await flush();
    expect(log).toContain("fail a rede");
    expect(log).toContain("cancel b");
    expect(starts).toHaveLength(2);
  });

  it("erro que não se repete (asr) falha sem nova tentativa", async () => {
    const { r, starts, log } = setup();
    r.push(job("a"));
    await flush();
    starts[0].ch.push({ t: "error", stage: "asr", message: "Não consegui ouvir direito." });
    await flush();
    expect(log).toContain("fail a asr");
    expect(starts).toHaveLength(1);
  });

  it("close() aborta tudo sem callbacks", async () => {
    const { r, starts, log } = setup();
    r.push(job("a"));
    r.push(job("b"));
    await flush();
    r.close();
    await flush();
    expect(starts[0].signal.aborted).toBe(true);
    expect(log).toEqual(["start a#0"]);
    r.push(job("c"));
    await flush();
    expect(starts).toHaveLength(1);
  });
});
