import "server-only";
import type { ConversaCfg, VozCfg } from "@/lib/types";
import { FERRAMENTA_ENCERRAR, FERRAMENTA_PEDIDO } from "@/lib/types";
import { VELOCIDADE_MAX, VELOCIDADE_MIN, type Paciencia } from "@/lib/vozes";
import { realtimeModel, reasoningEffort, transcribeModel } from "./env";
import { buildInstructions, nomeCrianca, previewInstructions, type InstrOpts } from "./prompts";

/**
 * Configuração da sessão da OpenAI Realtime (campo "session" de POST /v1/realtime/calls), montada só aqui.
 * Formato GA: type "realtime", audio.input/audio.output, tools, reasoning.
 */

/** semantic_vad: "low" espera mais (até ~8 s se a frase parece incompleta). Criança pequena para no meio. */
const EAGERNESS: Record<Paciencia, "low" | "medium" | "high"> = { alta: "low", media: "medium", baixa: "high" };

/** Uma resposta longa demais é cortada (áudio + raciocínio). Folga para 3 frases calmas. */
export const MAX_OUTPUT_TOKENS = 2000;

export type RealtimeSession = Record<string, unknown> & { type: "realtime"; model: string; instructions: string };

export const TOOLS = [
  {
    type: "function",
    name: FERRAMENTA_PEDIDO,
    description:
      "Anota no livro do personagem um desejo ou pedido de presente que a criança contou, para os pais verem depois. Chame em silêncio, sem anunciar, e continue a conversa.",
    parameters: {
      type: "object",
      properties: { descricao: { type: "string", description: "O pedido em poucas palavras, ex.: dinossauro verde que ruge" } },
      required: ["descricao"],
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: FERRAMENTA_ENCERRAR,
    description: "Desliga a ligação. Chame só DEPOIS de ter falado a despedida completa em voz alta.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
] as const;

const clampVel = (v: number) => (Number.isFinite(v) ? Math.min(VELOCIDADE_MAX, Math.max(VELOCIDADE_MIN, Math.round(v * 100) / 100)) : 1);
const vozDaOpenAI = (id: string) => (id.startsWith("voice_") ? { id } : id);

function transcricao(cfg: ConversaCfg) {
  const model = transcribeModel();
  if (!model) return null;
  const quem = cfg.personagem.tipo === "foto" ? cfg.personagem.nome : "o Papai Noel";
  const idade = cfg.crianca.idade ? ` de ${cfg.crianca.idade} anos` : "";
  const t: Record<string, unknown> = { model, prompt: `Criança brasileira${idade} conversando por chamada de vídeo com ${quem}.` };
  // gpt-transcribe/gpt-live-transcribe usam "languages" e "keywords"; os antigos, "language".
  if (/^gpt-(live-)?transcribe/.test(model)) {
    t.languages = ["pt"];
    t.keywords = [nomeCrianca(cfg), quem].filter((k) => k && k !== "a criança").slice(0, 5);
  } else t.language = "pt";
  return t;
}

function comRaciocinio(s: RealtimeSession): RealtimeSession {
  const effort = reasoningEffort();
  return effort ? { ...s, reasoning: { effort } } : s;
}

/** Sessão da ligação. */
export function buildSession(cfg: ConversaCfg, voz: VozCfg, opts: InstrOpts = {}): RealtimeSession {
  const input: Record<string, unknown> = {
    // celular na mão, no viva-voz, longe da boca: "far_field"
    noise_reduction: { type: "far_field" },
    turn_detection: {
      type: "semantic_vad",
      eagerness: EAGERNESS[voz.paciencia] ?? "low",
      create_response: true,
      interrupt_response: voz.interromper,
    },
  };
  const tr = transcricao(cfg);
  if (tr) input.transcription = tr;
  return comRaciocinio({
    type: "realtime",
    model: realtimeModel(),
    instructions: buildInstructions(cfg, opts),
    output_modalities: ["audio"],
    audio: { input, output: { voice: vozDaOpenAI(voz.voz), speed: clampVel(voz.velocidade) } },
    tools: TOOLS,
    tool_choice: "auto",
    max_output_tokens: MAX_OUTPUT_TOKENS,
  });
}

/** Sessão curtíssima do "Testar voz": não ouve ninguém (sem turn_detection) e só diz a frase fixa. */
export function buildPreviewSession(voz: string, velocidade: number, personagem: "papai-noel" | "foto"): { session: RealtimeSession; frase: string } {
  const { instrucoes, frase } = previewInstructions(personagem);
  return {
    frase,
    session: comRaciocinio({
      type: "realtime",
      model: realtimeModel(),
      instructions: instrucoes,
      output_modalities: ["audio"],
      audio: { input: { turn_detection: null }, output: { voice: vozDaOpenAI(voz), speed: clampVel(velocidade) } },
      max_output_tokens: 600,
    }),
  };
}

/** Versão mais simples da sessão, para tentar de novo quando a OpenAI recusa algum campo opcional (400). */
export function simplificar(s: RealtimeSession, motivo: string): RealtimeSession | null {
  const m = motivo.toLowerCase();
  const audio = (s.audio ?? {}) as { input?: Record<string, unknown>; output?: unknown };
  if (s.reasoning && m.includes("reasoning")) {
    const { reasoning: _r, ...resto } = s;
    return resto as RealtimeSession;
  }
  if (audio.input?.transcription && (m.includes("transcri") || m.includes("language") || m.includes("keyword"))) {
    const { transcription: _t, ...input } = audio.input;
    return { ...s, audio: { ...audio, input } };
  }
  return null;
}
