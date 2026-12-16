import "server-only";
import type { z } from "zod";
import type { Estagio, Fala } from "@/lib/types";
import { parseWav } from "@/lib/wav";
import type { CallToken } from "./auth";
import { santaVoice } from "./env";
import { MSG, type Send } from "./http";
import { AIError, codigoErro } from "./nvidia";
import { buildInstructions, nomeCrianca, nomePersonagem, openingMessages, toChatMessages } from "./prompts";
import type { Provider } from "./provider";
import type { TurnoMetaSchema } from "./schemas";
import { extractTools, makeSplitter } from "./texto";

/**
 * Um turno da conversa: (transcrição) → resposta em fluxo → voz FRASE A FRASE → ferramentas → fim.
 * A síntese da frase N roda enquanto o modelo escreve a N+1; o "reply" de cada frase sai junto com o
 * primeiro pedaço de áudio dela, para a legenda trocar quando a voz começa.
 */

export type TurnoMetaOk = z.infer<typeof TurnoMetaSchema>;
type Etapa = "asr" | "llm";
const MAX_TEXTO = 4000;

export class StageError extends Error {
  constructor(
    public stage: Etapa,
    public original?: unknown,
  ) {
    super(stage);
  }
}

async function step<T>(stage: Etapa, fn: () => Promise<T>, signal: AbortSignal): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (signal.aborted) throw e;
    throw new StageError(stage, e);
  }
}

export type TurnoCtx = {
  meta: TurnoMetaOk;
  wav: Uint8Array | null;
  provider: Provider;
  token: CallToken;
  now?: number;
};

export async function runTurno(ctx: TurnoCtx, send: Send, signal: AbortSignal): Promise<void> {
  const { meta, provider, token } = ctx;
  const t0 = Date.now();
  const now = ctx.now ?? t0;
  const log: Record<string, number | string | boolean> = { acao: meta.action };
  let history: Fala[] = meta.messages;

  if (meta.action === "turno") {
    const heard = await step(
      "asr",
      async () => {
        const { sampleRate, pcm } = parseWav(ctx.wav!);
        if (sampleRate !== 16000) throw new Error("WAV precisa ser de 16 kHz.");
        const userTurns = history.filter((f) => f.role === "user").length;
        const buf = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
        return (await provider.transcribe(buf, { userTurns, signal })).trim();
      },
      signal,
    );
    log.asrMs = Date.now() - t0;
    send({ t: "heard", text: heard });
    if (!heard) {
      send({ t: "end" });
      console.info("[turno]", JSON.stringify({ ...log, vazio: true }));
      return;
    }
    history = [...history, { role: "user", content: heard }];
  } else if (meta.action === "texto") {
    const texto = (meta.texto ?? "").trim();
    send({ t: "heard", text: texto });
    history = [...history, { role: "user", content: texto }];
  } else if (meta.action === "responder" && meta.instrucao?.trim()) {
    history = [...history, { role: "pais", content: meta.instrucao.trim() }];
  }

  const opts = { notas: meta.notas, elapsedMs: now - token.iat, maxMs: token.maxMs };
  const messages =
    meta.action === "abertura"
      ? openingMessages(meta.cfg, opts)
      : toChatMessages(buildInstructions(meta.cfg, opts), history, nomeCrianca(meta.cfg));

  // ----- Voz, em sequência, enquanto o texto ainda chega -----
  let voz = meta.voz;
  let reservaTentada = false;
  let fallback = false;
  let frases = 0;
  let chain: Promise<void> = Promise.resolve();

  const speak = async (frase: string) => {
    if (signal.aborted) return;
    if (fallback) return send({ t: "reply", text: frase });
    let replied = false;
    const reply = () => {
      if (replied) return;
      replied = true;
      send({ t: "reply", text: frase });
    };
    const tentar = async (v: string) => {
      for await (const chunk of provider.synthesize(frase, v, signal)) {
        if (signal.aborted) return;
        if (!replied && log.primeiroAudioMs == null) log.primeiroAudioMs = Date.now() - t0;
        reply();
        send({ t: "audio", pcm: Buffer.from(chunk).toString("base64") });
      }
    };
    try {
      await tentar(voz);
      return reply();
    } catch (e) {
      if (signal.aborted) return;
      log.ttsErro = codigoErro(e);
    }
    // Falhou antes do primeiro pedaço: tenta a voz padrão uma vez por turno.
    if (!replied && !reservaTentada) {
      reservaTentada = true;
      voz = santaVoice();
      log.vozReserva = true;
      try {
        await tentar(voz);
        return reply();
      } catch (e) {
        if (signal.aborted) return;
        log.ttsErro = codigoErro(e);
      }
    }
    // A voz do servidor não deu: o navegador fala com a voz do aparelho (o aviso vem ANTES da frase).
    fallback = true;
    log.fallback = true;
    send({ t: "tts-fallback" });
    reply();
  };

  const split = makeSplitter((frase) => {
    frases++;
    if (log.primeiraFraseMs == null) log.primeiraFraseMs = Date.now() - t0;
    chain = chain.then(() => speak(frase)).catch(() => {});
  });

  let full = "";
  try {
    for await (const p of provider.reply(messages, signal)) {
      if (signal.aborted) return;
      full += p;
      if (full.length > MAX_TEXTO) break;
      split(full, false);
    }
    split(full, true);
  } catch (e) {
    if (signal.aborted) throw e;
    await chain; // o que já foi escrito ainda é falado
    throw new StageError("llm", e);
  }
  await chain;
  if (signal.aborted) return;

  const tools = extractTools(full);
  if (!frases && !tools.encerrar && !tools.pedidos.length) throw new StageError("llm", new Error("resposta vazia"));
  for (const descricao of tools.pedidos) send({ t: "tool", name: "anotar_pedido", descricao });
  if (tools.encerrar) send({ t: "tool", name: "encerrar_ligacao" });
  send({ t: "end" });
  console.info("[turno]", JSON.stringify({ ...log, frases, totalMs: Date.now() - t0 }));
}

/** Erro de uma etapa → evento "error" em português. Log só com etapa e código, nunca o conteúdo. */
export function turnoFail(meta: TurnoMetaOk) {
  return (e: unknown, send: Send) => {
    const stage: Etapa = e instanceof StageError ? e.stage : "llm";
    const original = e instanceof StageError ? e.original : e;
    const semChave = original instanceof AIError && original.code === "IA_SEM_CHAVE";
    console.error("[turno]", JSON.stringify({ acao: meta.action, etapa: stage, erro: codigoErro(original) }));
    const message = semChave
      ? MSG.semChave
      : stage === "asr"
        ? "Não consegui ouvir direito."
        : `${nomePersonagem(meta.cfg)} não conseguiu responder agora.`;
    send({ t: "error", stage: stage as Estagio, message });
  };
}
