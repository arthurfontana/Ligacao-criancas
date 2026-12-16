// Diagnóstico (tela "Diagnóstico" e botão "Testar voz"). Funções independentes, cada uma devolvendo
// { st, info } em português. Chame-as a partir de um toque: o áudio é liberado na primeira linha de cada uma.
import type { ConversaCfg, LiveEvent } from "@/lib/types";
import { PCM_RATE } from "@/lib/types";
import { VOZ_PADRAO } from "@/lib/vozes";
import { encodeWav, pcm16ToFloat32 } from "@/lib/wav";
import { createDeviceVoice } from "./device-voice";
import { AUDIO_CONSTRAINTS, createOutput, liveSupported } from "./engine";
import { ApiError } from "./ndjson";
import { base64ToBytes, downsample, rms } from "./pcm";
import { bell } from "./sounds";
import { httpTransport, type CallTransport } from "./transport";

export type DiagStatus = "ok" | "warn" | "fail";
export type DiagResult = { st: DiagStatus; info: string };

type DiagDeps = { transport?: CallTransport };

const CFG_TESTE: ConversaCfg = { crianca: { nome: "Teste" }, missao: "", personagem: { tipo: "papai-noel" } };
const FRASE_NOEL = "Ho, ho, ho! Olá, aqui é o Papai Noel, falando lá do Polo Norte!";
const FRASE_FOTO = "Oi! Esta é a minha voz. Gostou?";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const ms = (t0: number) => Math.round(performance.now() - t0);
const errMsg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

// ---- AudioContext do diagnóstico (um só, criado no primeiro toque) ----
let shared: AudioContext | null = null;

/** Cria/retoma o contexto de forma síncrona (precisa estar dentro do toque). */
function diagCtx(): AudioContext | null {
  try {
    if (typeof window === "undefined") return null;
    if (!shared || shared.state === "closed") {
      const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!C) return null;
      shared = new C();
    }
    if (shared.state !== "running") void shared.resume().catch(() => {});
    return shared;
  } catch {
    return null;
  }
}

function transportOf(d?: DiagDeps): CallTransport {
  return d?.transport ?? httpTransport();
}

// ---- Reprodução com medição ----
type PlayResult = {
  replyMs: number | null;
  audioMs: number | null;
  chunks: number;
  peak: number;
  fallback: boolean;
  error: string | null;
  heard: string | null;
  firstReply: string;
};

/** Toca os `audio` de um fluxo NDJSON (com o tom) e mede o pico no AnalyserNode. */
async function playEvents(events: AsyncIterable<LiveEvent>, tom: number, ctx: AudioContext | null): Promise<PlayResult> {
  const r: PlayResult = { replyMs: null, audioMs: null, chunks: 0, peak: 0, fallback: false, error: null, heard: null, firstReply: "" };
  const t0 = performance.now();
  const out = ctx ? createOutput(ctx) : null;
  let nextStart = 0;
  const meter = setInterval(() => {
    if (out) r.peak = Math.max(r.peak, out.level());
  }, 25);
  try {
    for await (const ev of events) {
      if (ev.t === "heard") r.heard = ev.text;
      else if (ev.t === "reply" && r.replyMs === null) {
        r.replyMs = ms(t0);
        r.firstReply = ev.text;
      } else if (ev.t === "audio" && ctx && out) {
        if (r.audioMs === null) r.audioMs = ms(t0);
        r.chunks++;
        const samples = pcm16ToFloat32(base64ToBytes(ev.pcm));
        if (!samples.length) continue;
        const buf = ctx.createBuffer(1, samples.length, PCM_RATE);
        buf.copyToChannel(new Float32Array(samples), 0);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = tom;
        src.connect(out.input);
        const at = Math.max(ctx.currentTime, nextStart);
        nextStart = at + buf.duration / tom;
        src.start(at);
      } else if (ev.t === "tts-fallback") r.fallback = true;
      else if (ev.t === "error") r.error = ev.message;
      else if (ev.t === "end") break;
    }
    // Espera o áudio agendado terminar (no máximo 12 s), medindo o volume.
    if (ctx) {
      const limit = performance.now() + 12_000;
      while (ctx.currentTime < nextStart && performance.now() < limit) await sleep(50);
    }
  } catch (e) {
    r.error = errMsg(e, "Erro inesperado.");
  } finally {
    clearInterval(meter);
    await sleep(80);
    out?.disconnect();
  }
  return r;
}

function speakDevice(text: string, tom: number): Promise<boolean> {
  const dv = createDeviceVoice();
  if (!dv.available()) return Promise.resolve(false);
  return new Promise((res) => {
    let started = false;
    dv.speak(text, { tom, onStart: () => (started = true), onEnd: () => res(started) });
  });
}

// ---- Testes ----

export async function diagSuporte(): Promise<DiagResult> {
  diagCtx(); // libera o áudio já no toque, para os testes seguintes
  if (typeof window === "undefined") return { st: "fail", info: "fora do navegador" };
  const w = window as unknown as Record<string, unknown>;
  const itens: [string, boolean][] = [
    ["HTTPS", !!window.isSecureContext],
    ["microfone", !!navigator.mediaDevices?.getUserMedia],
    ["Web Audio", !!(w.AudioContext || w.webkitAudioContext)],
    ["AudioWorklet", typeof w.AudioWorkletNode !== "undefined"],
    ["WebAssembly", typeof WebAssembly === "object"],
    ["voz do aparelho", !!window.speechSynthesis],
    ["tela acesa", !!(navigator as Navigator & { wakeLock?: unknown }).wakeLock],
  ];
  const faltam = itens.filter(([, ok]) => !ok).map(([n]) => n);
  const info = faltam.length ? `falta: ${faltam.join(", ")}` : "tudo disponível";
  if (!liveSupported() || !window.isSecureContext) return { st: "fail", info };
  return { st: faltam.length ? "warn" : "ok", info };
}

/** Grava por `dur` ms e mede o pico de volume do microfone. */
export async function diagMicrofone(dur = 3000): Promise<DiagResult> {
  const ctx = diagCtx();
  if (!ctx) return { st: "fail", info: "Web Audio indisponível" };
  if (!navigator.mediaDevices?.getUserMedia) return { st: "fail", info: "este navegador não dá acesso ao microfone" };
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CONSTRAINTS });
  } catch (e) {
    const name = (e as { name?: string } | null)?.name;
    return { st: "fail", info: name === "NotAllowedError" ? "permissão negada" : `não abriu (${name ?? "erro"})` };
  }
  try {
    const src = ctx.createMediaStreamSource(stream);
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    src.connect(an);
    const buf = new Float32Array(an.fftSize);
    let peak = 0;
    const end = performance.now() + dur;
    while (performance.now() < end) {
      an.getFloatTimeDomainData(buf);
      peak = Math.max(peak, rms(buf));
      await sleep(40);
    }
    src.disconnect();
    const label = stream.getAudioTracks()[0]?.label || "microfone";
    const info = `pico de volume ${peak.toFixed(3)} (${label})`;
    if (peak >= 0.02) return { st: "ok", info };
    if (peak > 0.002) return { st: "warn", info: `${info}: muito baixo, fale perto do aparelho` };
    return { st: "fail", info: `${info}: nenhum som captado` };
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

/** Código de acesso (via /api/vozes). */
export async function diagCodigo(codigo: string, d?: DiagDeps): Promise<DiagResult> {
  if (!codigo.trim()) return { st: "fail", info: "código de acesso não preenchido" };
  const t0 = performance.now();
  try {
    const r = await transportOf(d).vozes(codigo);
    return { st: "ok", info: `código aceito em ${ms(t0)} ms · ${r.vozes.length} vozes (padrão ${r.padrao})` };
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return { st: "fail", info: "Código de acesso incorreto." };
    return { st: "fail", info: errMsg(e, "falhou") };
  }
}

/** /api/sessao com a configuração atual. */
export async function diagSessao(codigo: string, cfg: ConversaCfg, d?: DiagDeps): Promise<DiagResult> {
  const t0 = performance.now();
  try {
    const r = await transportOf(d).sessao({ codigo, cfg });
    return { st: "ok", info: `sessão aceita em ${ms(t0)} ms · máximo ${r.maxMinutos} min · voz ${r.voz}` };
  } catch (e) {
    if (e instanceof ApiError && e.status === 429) return { st: "warn", info: errMsg(e, "limite de ligações") };
    return { st: "fail", info: errMsg(e, "falhou") };
  }
}

/** Saudação de teste: tempo até a 1ª frase e o 1º áudio, toca e mede o pico no AnalyserNode. */
export async function diagProvedor(codigo: string, voz: string, tom: number, d?: DiagDeps): Promise<DiagResult> {
  const ctx = diagCtx();
  const tr = transportOf(d);
  try {
    const s = await tr.sessao({ codigo, cfg: CFG_TESTE, voz });
    const r = await playEvents(
      tr.turno({ action: "abertura", token: s.token, cfg: CFG_TESTE, voz: s.voz || voz, messages: [] }, null),
      tom,
      ctx,
    );
    if (r.error) return { st: "fail", info: r.error };
    const tempos = `1ª frase em ${r.replyMs ?? "?"} ms, 1º áudio em ${r.audioMs ?? "?"} ms`;
    if (r.fallback || !r.chunks)
      return { st: "warn", info: `${tempos}; a voz do servidor falhou (a ligação usaria a voz do aparelho)` };
    const info = `${tempos}, ${r.chunks} pedaços, pico de volume ${r.peak.toFixed(3)}`;
    if (r.peak < 0.01) return { st: "warn", info: `${info}: o áudio não saiu (volume ou modo silencioso?)` };
    return { st: "ok", info };
  } catch (e) {
    return { st: "fail", info: errMsg(e, "falhou") };
  }
}

/** Grava 4 s, manda como turno e mostra o que o servidor ouviu. */
export async function diagTranscricao(codigo: string, d?: DiagDeps): Promise<DiagResult> {
  const ctx = diagCtx();
  if (!ctx) return { st: "fail", info: "Web Audio indisponível" };
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CONSTRAINTS });
  } catch (e) {
    return { st: "fail", info: `microfone não abriu (${(e as { name?: string })?.name ?? "erro"})` };
  }
  const parts: Float32Array[] = [];
  try {
    const src = ctx.createMediaStreamSource(stream);
    // ScriptProcessor (obsoleto, mas presente no Chrome e no Safari) basta para 4 s de gravação.
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const mute = ctx.createGain();
    mute.gain.value = 0;
    proc.onaudioprocess = (ev) => parts.push(new Float32Array(ev.inputBuffer.getChannelData(0)));
    src.connect(proc);
    proc.connect(mute);
    mute.connect(ctx.destination);
    await sleep(4000);
    proc.onaudioprocess = null;
    src.disconnect();
    proc.disconnect();
    mute.disconnect();
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
  const total = parts.reduce((s, p) => s + p.length, 0);
  const all = new Float32Array(total);
  let o = 0;
  for (const p of parts) {
    all.set(p, o);
    o += p.length;
  }
  const wav = encodeWav(downsample(all, ctx.sampleRate, 16000), 16000);
  const tr = transportOf(d);
  const ac = new AbortController();
  const t0 = performance.now();
  try {
    const s = await tr.sessao({ codigo, cfg: CFG_TESTE });
    for await (const ev of tr.turno(
      { action: "turno", token: s.token, cfg: CFG_TESTE, voz: s.voz || VOZ_PADRAO, messages: [] },
      wav,
      ac.signal,
    )) {
      if (ev.t === "heard") {
        ac.abort(); // só a transcrição interessa: não gasta a resposta nem a voz
        const t = ev.text.trim();
        if (!t) return { st: "warn", info: `não entendi nada em ${ms(t0)} ms: fale perto do microfone durante os 4 s` };
        return { st: "ok", info: `ouviu em ${ms(t0)} ms: "${t.slice(0, 80)}"` };
      }
      if (ev.t === "error") return { st: "fail", info: ev.message };
      if (ev.t === "end") break;
    }
    return { st: "fail", info: "o servidor não devolveu a transcrição" };
  } catch (e) {
    return { st: "fail", info: errMsg(e, "falhou") };
  } finally {
    ac.abort();
  }
}

/** Estado do áudio e dois toques de sino. */
export async function diagSino(): Promise<DiagResult> {
  const ctx = diagCtx();
  if (!ctx) return { st: "fail", info: "áudio indisponível" };
  await sleep(150);
  bell(ctx, 659, ctx.currentTime + 0.02, 0.6);
  bell(ctx, 784, ctx.currentTime + 0.22, 0.8);
  await sleep(300);
  const state = ctx.state as string;
  return {
    st: state === "running" ? "ok" : "warn",
    info: `estado do áudio: ${state}${state !== "running" ? " (no iPhone, tire do modo silencioso e toque de novo)" : ""}`,
  };
}

/** Botão "Testar voz": frase fixa do servidor com a voz e o tom escolhidos. */
export async function previewVoice(
  codigo: string,
  voz: string,
  tom: number,
  personagem: "papai-noel" | "foto" = "papai-noel",
  d?: DiagDeps,
): Promise<DiagResult> {
  const ctx = diagCtx();
  createDeviceVoice().unlock();
  const frase = personagem === "foto" ? FRASE_FOTO : FRASE_NOEL;
  const r = await playEvents(transportOf(d).vozTeste({ codigo, voz, personagem }), tom, ctx);
  if (r.error && !r.chunks) {
    if (/c[oó]digo/i.test(r.error)) return { st: "fail", info: r.error };
    const ok = await speakDevice(frase, tom);
    return ok
      ? { st: "warn", info: `a voz do servidor falhou (${r.error}); falou a voz do aparelho` }
      : { st: "fail", info: r.error };
  }
  if (r.fallback || !r.chunks) {
    const ok = await speakDevice(frase, tom);
    return ok
      ? { st: "warn", info: "a voz do servidor falhou; falou a voz do aparelho" }
      : { st: "fail", info: "nenhuma voz funcionou neste aparelho" };
  }
  if (r.peak < 0.01) return { st: "warn", info: "a voz chegou, mas não saiu som (volume ou modo silencioso?)" };
  return { st: "ok", info: `a voz falou (1º áudio em ${r.audioMs} ms). Se não ouviu, confira o volume.` };
}
