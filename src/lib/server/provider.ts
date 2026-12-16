import "server-only";
import { mockOn } from "./env";
import { complete, streamReply } from "./nvidia";
import type { Msg } from "./prompts";
import { listVoices, synthesize, transcribe } from "./riva";
import { createMockProvider } from "./mock-provider";

/** Interface única usada pelas rotas: NVIDIA de verdade ou o simulado (LIVE_MOCK=1). */
export interface Provider {
  /** PCM int16 mono 16 kHz → texto. `userTurns` = falas da criança já no histórico (o simulado usa). */
  transcribe(pcm16k: Buffer, ctx?: { userTurns?: number; signal?: AbortSignal }): Promise<string>;
  /** Resposta da conversa em pedaços de texto (pode conter marcas [[...]]). */
  reply(messages: Msg[], signal?: AbortSignal): AsyncIterable<string>;
  /** Resposta inteira (resumo). */
  complete(messages: Msg[]): Promise<string>;
  /** PCM int16 mono 22050 Hz da frase. */
  synthesize(text: string, voz: string, signal?: AbortSignal): AsyncIterable<Buffer>;
  listVoices(): Promise<string[]>;
}

export const nvidiaProvider: Provider = {
  transcribe: (pcm, ctx) => transcribe(pcm, { signal: ctx?.signal }),
  reply: (messages, signal) => streamReply(messages, { signal, maxTokens: 220, temperature: 0.7 }),
  complete: (messages) => complete(messages, { maxTokens: 300, temperature: 0.4 }),
  synthesize: (text, voz, signal) => synthesize(text, voz, signal),
  listVoices: () => listVoices(),
};

let override: Provider | null = null;

/** Só para testes: injeta um provedor falso (null volta ao normal). */
export function setProviderForTests(p: Provider | null): void {
  override = p;
}

/** Provedor desta requisição. O simulado lê o cabeçalho x-mock (falhas controladas, só fora de produção). */
export function getProvider(req: Request): Provider {
  if (override) return override;
  if (mockOn()) return createMockProvider(req.headers.get("x-mock") ?? "");
  return nvidiaProvider;
}
