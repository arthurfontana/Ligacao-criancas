import "server-only";
import { PCM_RATE } from "@/lib/types";
import { VOZES_PADRAO } from "@/lib/vozes";
import { AIError } from "./nvidia";
import type { Provider } from "./provider";
import { MARCA_PAIS, type Msg } from "./prompts";

/**
 * Provedor simulado (LIVE_MOCK=1): determinístico, sem chave e sem internet. Usado pelos testes E2E,
 * que dependem EXATAMENTE destas frases. Falhas controladas pelo cabeçalho x-mock (lista por vírgula):
 * llm-erro, asr-erro, tts-erro (força tts-fallback), lento (2 s antes do texto).
 */

export const FALAS_CRIANCA = ["Oi Papai Noel!", "Eu quero um dinossauro verde que ruge.", "Eu comi toda a salada hoje.", "Tchau Papai Noel!"];

const abortError = () => Object.assign(new Error("cancelado"), { name: "AbortError" });

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(abortError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** RMS (0..1) de PCM int16 little-endian. */
export function rmsPcm16(pcm: Buffer): number {
  const n = pcm.length >> 1;
  if (!n) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const v = pcm.readInt16LE(i * 2) / 32768;
    sum += v * v;
  }
  return Math.sqrt(sum / n);
}

/** Último segmento da última mensagem "user" (falas seguidas são juntadas com linha em branco). */
function ultimoSegmento(messages: Msg[]): string {
  const u = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
  return u.split("\n\n").at(-1) ?? "";
}

/** Texto que o "modelo" simulado responde (§4.5 do plano). */
export function mockReplyText(messages: Msg[]): string {
  const system = messages[0]?.role === "system" ? messages[0].content : "";
  const nome = system.match(/Sobre a criança \(dados dos pais\): nome ([^,.\n]+)/)?.[1]?.trim() || "amiguinho";
  const notas = [...system.matchAll(/^<<<(.*)>>>$/gm)].map((m) => m[1]);
  const blocoNotas = system.includes("INSTRUÇÕES DOS PAIS PARA AS PRÓXIMAS RESPOSTAS");
  const ultimaNota = blocoNotas ? notas.at(-1) : undefined;
  const seg = ultimoSegmento(messages);
  const despedida = `Ho, ho, ho! Foi muito bom falar com você, ${nome}. Feliz Natal! [[encerrar_ligacao]]`;

  let t: string;
  if (system.includes("Comece a ligação:")) t = `Ho, ho, ho! Olá, ${nome}! Que alegria falar com você. Como você está?`;
  else if (system.includes("[AVISO]")) t = despedida;
  else if (seg.startsWith(MARCA_PAIS)) {
    const instr = seg.slice(MARCA_PAIS.length).trim();
    t = /despe[cç]a/i.test(instr) ? despedida : `Ho, ho, ho! Os duendes me contaram uma coisa: ${instr.replace(/[.!?\s]+$/, "")}.`;
  } else {
    const fala = (seg.match(/disse: "([\s\S]*)"$/)?.[1] ?? seg).toLowerCase();
    if (/dinossauro/.test(fala))
      t = "Um dinossauro verde que ruge! Vou anotar no meu livro. [[anotar_pedido: dinossauro verde que ruge]] E o que mais você me conta?";
    else if (/\btchau\b/.test(fala)) t = `Tchau, ${nome}! Feliz Natal! [[encerrar_ligacao]]`;
    else if (/\boi\b/.test(fala))
      t = `Ho, ho, ho! Que bom ouvir a sua voz, ${nome}! Aqui no Polo Norte está nevando muito e as renas estão brincando lá fora. Me conta, o que você mais gosta de fazer?`;
    else t = "Ho, ho, ho! Que legal! E o que mais?";
  }
  if (ultimaNota) t += ` Lembrei: ${ultimaNota.replace(/[.!?\s]+$/, "")}.`;
  return t;
}

/** PCM int16 "parecido com fala": harmônicos de ~140 Hz com envelope de sílabas de ~5 Hz, amplitude 0,3. */
export function mockSpeechPcm(text: string): Buffer {
  const ms = Math.min(7000, Math.max(500, text.length * 60));
  const n = Math.round((PCM_RATE * ms) / 1000);
  const out = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const t = i / PCM_RATE;
    const f0 = 140 * (1 + 0.05 * Math.sin(2 * Math.PI * 0.7 * t));
    const voz = Math.sin(2 * Math.PI * f0 * t) + 0.5 * Math.sin(4 * Math.PI * f0 * t) + 0.25 * Math.sin(6 * Math.PI * f0 * t);
    const silaba = Math.max(0, Math.sin(2 * Math.PI * 5 * t)) ** 0.6;
    const borda = Math.min(1, t / 0.03, (ms / 1000 - t) / 0.03);
    out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, (0.3 / 1.75) * voz * silaba * borda)) * 32767), i * 2);
  }
  return out;
}

export function createMockProvider(header: string): Provider {
  const flags = new Set(header.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
  return {
    async transcribe(pcm, ctx) {
      await sleep(30, ctx?.signal);
      if (flags.has("asr-erro")) throw new AIError("IA_INDISPONIVEL", "simulado: asr-erro");
      if (rmsPcm16(pcm) < 0.01) return "";
      return FALAS_CRIANCA[(ctx?.userTurns ?? 0) % FALAS_CRIANCA.length];
    },
    async *reply(messages, signal) {
      if (flags.has("lento")) await sleep(2000, signal);
      if (flags.has("llm-erro")) throw new AIError("IA_INDISPONIVEL", "simulado: llm-erro");
      const t = mockReplyText(messages);
      for (let i = 0; i < t.length; i += 12) {
        await sleep(15, signal);
        yield t.slice(i, i + 12);
      }
    },
    async complete(messages) {
      if (flags.has("llm-erro")) throw new AIError("IA_INDISPONIVEL", "simulado: llm-erro");
      const pedidos = messages.at(-1)?.content.match(/Pedidos anotados: (.*)$/)?.[1] ?? "nenhum";
      return `Resumo simulado: ${pedidos === "nenhum" ? "sem pedidos" : pedidos}.`;
    },
    async *synthesize(text, _voz, signal) {
      if (flags.has("tts-erro")) throw new AIError("IA_INDISPONIVEL", "simulado: tts-erro");
      const pcm = mockSpeechPcm(text);
      const passo = (PCM_RATE / 10) * 2; // 100 ms
      for (let i = 0; i < pcm.length; i += passo) {
        await sleep(3, signal); // bem mais rápido que o tempo real
        yield pcm.subarray(i, i + passo);
      }
    },
    async listVoices() {
      return VOZES_PADRAO.map((v) => v.id);
    },
  };
}
