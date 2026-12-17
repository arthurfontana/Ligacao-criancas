// Diagnóstico (tela "Diagnóstico" e botão "Testar voz"). Funções independentes, cada uma devolvendo
// { st, info } em português. Chame-as a partir de um toque: o áudio é criado na primeira linha de cada uma.
import type { CodigoResposta, ConversaCfg, VozTesteResposta } from "@/lib/types";
import { AUDIO_CONSTRAINTS, createAudioOut, liveSupported } from "./audio-out";
import { conectar } from "./index";
import { ApiError, postJson } from "./link";
import { responder } from "./protocol";
import { bell } from "./sounds";

export type DiagStatus = "ok" | "warn" | "fail";
export type DiagResult = { st: DiagStatus; info: string };

const CFG_TESTE: ConversaCfg = { crianca: { nome: "Teste" }, missao: "", personagem: { tipo: "papai-noel" } };
const LIMITE_VOZ_MS = 20_000;

const s = (ms: number) => `${(ms / 1000).toFixed(1).replace(".", ",")} s`;
const num = (n: number) => n.toFixed(2).replace(".", ",");
const errMsg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

export async function diagSuporte(): Promise<DiagResult> {
  const faltando: string[] = [];
  try {
    if (typeof RTCPeerConnection === "undefined") faltando.push("WebRTC");
    if (!navigator.mediaDevices?.getUserMedia) faltando.push("microfone (getUserMedia)");
    if (!(window.AudioContext ?? (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext)) faltando.push("Web Audio");
    if (!window.isSecureContext) faltando.push("endereço seguro (https)");
  } catch {
    faltando.push("APIs do navegador");
  }
  if (faltando.length || !liveSupported()) return { st: "fail", info: `Falta: ${faltando.join(", ") || "suporte a voz"}. Use o Chrome (Android) ou o Safari (iPhone) atualizados.` };
  return { st: "ok", info: "WebRTC, microfone e Web Audio disponíveis." };
}

/** Abre o microfone por `ms` e mede o pico de volume. */
export async function diagMicrofone(ms: number): Promise<DiagResult> {
  const out = createAudioOut();
  let stream: MediaStream | null = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CONSTRAINTS });
    const ctx = out.ctx;
    if (!ctx) return { st: "warn", info: "Microfone liberado, mas o áudio do aparelho não abriu para medir o volume." };
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Float32Array(1024);
    let pico = 0;
    const fim = performance.now() + ms;
    while (performance.now() < fim) {
      an.getFloatTimeDomainData(buf);
      for (const v of buf) pico = Math.max(pico, Math.abs(v));
      await new Promise((r) => setTimeout(r, 50));
    }
    if (pico > 0.05) return { st: "ok", info: `Pico de volume ${num(pico)} (bom).` };
    if (pico > 0.01) return { st: "warn", info: `Pico de volume ${num(pico)}: baixo. Fale mais perto do celular.` };
    return { st: "fail", info: "Não ouvi nada. Confira se o microfone não está no mudo ou ocupado por outro app." };
  } catch (e) {
    const name = (e as { name?: string } | null)?.name ?? "";
    if (name === "NotAllowedError" || name === "SecurityError") return { st: "fail", info: "O microfone está bloqueado para este site. Libere no cadeado ao lado do endereço." };
    return { st: "fail", info: "Não encontrei um microfone neste aparelho." };
  } finally {
    stream?.getTracks().forEach((t) => t.stop());
    out.close();
  }
}

/** Confere o código no servidor (/api/codigo). Não gasta créditos da OpenAI. */
export async function diagCodigo(codigo: string): Promise<DiagResult> {
  try {
    const r = await postJson<CodigoResposta>("/api/codigo", { codigo });
    return { st: "ok", info: `Código aceito${r.simulado ? " (servidor no modo simulado)" : ""}. Modelo de voz: ${r.modelo}.` };
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return { st: "fail", info: "Código de acesso incorreto." };
    return { st: "fail", info: errMsg(e, "O servidor não respondeu.") };
  }
}

/**
 * "Testar voz" e "Conexão com a OpenAI": abre uma sessão curtíssima (mesmo modelo e voz da ligação), que só
 * diz uma frase fixa, e mede o tempo até conectar, até o primeiro som e o volume no AnalyserNode.
 * Custa uma fração de centavo de dólar por teste.
 */
export async function previewVoice(codigo: string, voz: string, velocidade: number, personagem: "papai-noel" | "foto"): Promise<DiagResult> {
  const audio = createAudioOut(); // síncrono, dentro do toque
  audio.unlock();
  const t0 = performance.now();
  try {
    const { link, resposta } = await conectar<VozTesteResposta>("/api/voz-teste", { codigo, voz, velocidade, personagem }, null, audio, (r) => ({
      cfg: CFG_TESTE,
      frase: r.frase,
    }));
    audio.attach(link.audio);
    const tConexao = performance.now() - t0;
    return await new Promise<DiagResult>((resolve) => {
      let tSom = 0;
      let pico = 0;
      let terminou = false;
      const medir = setInterval(() => (pico = Math.max(pico, audio.level())), 30);
      const fim = (r: DiagResult) => {
        if (terminou) return;
        terminou = true;
        clearInterval(medir);
        clearTimeout(limite);
        link.close();
        audio.close();
        resolve(r);
      };
      const limite = setTimeout(
        () => fim(tSom ? { st: "warn", info: `a voz começou em ${s(tSom)}, mas não terminou a tempo.` } : { st: "fail", info: "a voz não chegou em 20 s." }),
        LIMITE_VOZ_MS,
      );
      const base = () =>
        `${resposta.simulado ? "simulador: " : ""}conectou em ${s(tConexao)}, 1º som em ${s(tSom)}, ${audio.saida() === "alto-falante" ? "pelo alto-falante" : "pelo elemento de áudio (pode sair baixo)"}`;
      link.onEvent((ev) => {
        if (ev.type === "output_audio_buffer.started") {
          if (!tSom) tSom = performance.now() - t0;
          audio.speaking(true);
        } else if (ev.type === "output_audio_buffer.stopped")
          setTimeout(
            () =>
              fim(
                pico > 0.01
                  ? { st: tSom < 4000 ? "ok" : "warn", info: `${base()}, volume ${num(pico)}.` }
                  : { st: "warn", info: `${base()}; o volume não pôde ser medido neste aparelho (a boca do desenho é simulada).` },
              ),
            200,
          );
        else if (ev.type === "response.done") {
          const st = (ev.response as { status?: string } | undefined)?.status;
          if (st === "failed") fim({ st: "fail", info: "a OpenAI não conseguiu gerar a voz agora." });
        }
      });
      link.onStatus(() => fim({ st: "fail", info: "a conexão caiu durante o teste." }));
      link.send(responder());
    });
  } catch (e) {
    audio.close();
    return { st: "fail", info: errMsg(e, "Não consegui testar a voz agora.") };
  }
}

export async function diagSino(): Promise<DiagResult> {
  const out = createAudioOut();
  try {
    const ctx = out.ctx;
    if (!ctx) return { st: "fail", info: "Web Audio indisponível: o toque do telefone não vai soar." };
    bell(ctx, 880, ctx.currentTime + 0.02, 0.5);
    await new Promise((r) => setTimeout(r, 600));
    return ctx.state === "running" ? { st: "ok", info: "AudioContext funcionando (tocou um sino)." } : { st: "warn", info: `AudioContext em "${ctx.state}": toque na tela e tente de novo.` };
  } finally {
    out.close();
  }
}
