/**
 * Confere a chave e a configuração da sessão na OpenAI SEM GASTAR créditos:
 * cria um "client secret" (POST /v1/realtime/client_secrets) com a mesma configuração que a ligação usa
 * (modelo, voz, raciocínio, transcrição, detecção de fala, ferramentas). A OpenAI valida tudo e devolve um
 * token temporário que nunca é usado: nenhum áudio é gerado, nada é cobrado.
 *
 * Uso: GPT_API_KEY=... npm run testar:openai    (ou com a chave no .env.local)
 * Mostra só o status e, se der erro, o código e o campo recusado. Nunca imprime a chave.
 */
import { readFileSync } from "node:fs";

function lerEnvLocal(nome: string): string {
  try {
    const linha = readFileSync(".env.local", "utf8")
      .split(/\r?\n/)
      .find((l) => l.startsWith(`${nome}=`));
    return linha ? linha.slice(nome.length + 1).trim().replace(/^["']|["']$/g, "") : "";
  } catch {
    return "";
  }
}
const env = (n: string) => (process.env[n] ?? "").trim() || lerEnvLocal(n);

const chave = env("GPT_API_KEY") || env("OPENAI_API_KEY");
if (!chave) {
  console.error("Sem chave: defina GPT_API_KEY (no terminal ou no .env.local).");
  process.exit(1);
}
const modelo = env("SANTA_MODEL") || "gpt-realtime-2.1-mini";
const voz = env("SANTA_VOICE") || "cedar";
const esforco = env("SANTA_REASONING") || "low";
const transcricao = env("OPENAI_TRANSCRIBE_MODEL") || "gpt-transcribe";
const base = (env("OPENAI_BASE_URL") || "https://api.openai.com/v1").replace(/\/$/, "");

// O mesmo formato de src/lib/server/session.ts (resumido: instruções curtas, uma ferramenta).
const session: Record<string, unknown> = {
  type: "realtime",
  model: modelo,
  instructions: "Você é o Papai Noel. Fale só em português do Brasil.",
  output_modalities: ["audio"],
  audio: {
    input: {
      noise_reduction: { type: "far_field" },
      turn_detection: { type: "semantic_vad", eagerness: "low", create_response: true, interrupt_response: true },
      ...(transcricao === "off" ? {} : { transcription: { model: transcricao, languages: ["pt"], keywords: ["Papai Noel"] } }),
    },
    output: { voice: voz, speed: 0.95 },
  },
  tools: [{ type: "function", name: "encerrar_ligacao", description: "Desliga a ligação.", parameters: { type: "object", properties: {} } }],
  tool_choice: "auto",
  max_output_tokens: 2000,
  ...(esforco === "off" ? {} : { reasoning: { effort: esforco } }),
};

const r = await fetch(`${base}/realtime/client_secrets`, {
  method: "POST",
  headers: { authorization: `Bearer ${chave}`, "content-type": "application/json" },
  body: JSON.stringify({ expires_after: { anchor: "created_at", seconds: 10 }, session }),
});
const corpo = (await r.json().catch(() => ({}))) as { error?: { code?: string; param?: string; message?: string }; session?: { model?: string } };
if (r.ok) {
  console.log(`OK (${r.status}): a OpenAI aceitou a chave e a sessão — modelo ${corpo.session?.model ?? modelo}, voz ${voz}, raciocínio ${esforco}, transcrição ${transcricao}.`);
} else {
  const e = corpo.error ?? {};
  console.error(`Recusado (${r.status}): ${[e.code, e.param, e.message].filter(Boolean).join(" · ") || "sem detalhe"}`);
  if (r.status === 401) console.error("→ a chave foi recusada: confira GPT_API_KEY.");
  if (r.status === 429) console.error("→ limite ou falta de créditos: confira o saldo em platform.openai.com.");
  if (r.status === 400) console.error("→ algum campo foi recusado. Na ligação, o servidor tenta de novo sem raciocínio/transcrição; aqui, teste com SANTA_REASONING=off ou OPENAI_TRANSCRIBE_MODEL=off.");
  process.exit(2);
}
