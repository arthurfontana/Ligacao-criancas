// Harness: o controlador real (motor de áudio, VAD de /vad/, transporte HTTP) contra o servidor falso do Vite.
import { createCall, type CallController } from "@/lib/call";

let call: CallController | null = null;
let peak = 0;
const ctxs: AudioContext[] = [];
const Orig = window.AudioContext;
// Conta os AudioContext criados (deve ser um só) e guarda para conferir o "closed" no fim.
window.AudioContext = class extends Orig {
  constructor(o?: AudioContextOptions) {
    super(o);
    ctxs.push(this);
  }
} as typeof AudioContext;

const $ = (id: string) => document.getElementById(id)!;
$("iniciar").addEventListener("click", () => {
  call = createCall({
    codigo: "teste",
    cfg: { crianca: { nome: "Leo" }, missao: "", personagem: { tipo: "papai-noel" } },
    voz: "PT-BR.Diego",
    tom: 0.88,
    silencioMs: 900,
    interromper: true,
  });
  call.subscribe((s) => ($("estado").textContent = JSON.stringify({ ...s, transcript: s.transcript.length }, null, 1)));
  call.prepare().catch((e) => console.warn("prepare falhou", e));
  call.startRinging();
});
$("atender").addEventListener("click", () => call?.answer());
$("desligar").addEventListener("click", () => call?.hangup("pais"));

function loop() {
  if (call) peak = Math.max(peak, call.outputLevel());
  requestAnimationFrame(loop);
}
loop();

Object.assign(window, {
  __h: {
    state: () => call?.getState(),
    log: () => call?.log(),
    peak: () => peak,
    resetPeak: () => (peak = 0),
    level: () => call?.outputLevel() ?? 0,
    ctxs: () => ctxs.map((c) => c.state),
  },
});
