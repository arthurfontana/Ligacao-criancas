import "server-only";
import path from "node:path";
import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";
import { isVozId } from "@/lib/vozes";
import { apiKey, asrFunctionId, ttsFunctionId } from "./env";
import { AIError } from "./nvidia";

/**
 * Cliente gRPC do NVIDIA Riva (transcrição e voz) hospedado em grpc.nvcf.nvidia.com, adaptado do
 * Business Result: aqui a fala é em pt-BR (Parakeet multilíngue) e a voz é a Magpie multilíngue.
 */

const TARGET = "grpc.nvcf.nvidia.com:443";
const ASR_TIMEOUT_MS = 15_000;
const TTS_TIMEOUT_MS = 20_000;
const CHUNK_BYTES = 3200; // 100 ms de PCM 16 kHz int16
export const IDIOMA = "pt-BR";
export const TTS_RATE = 22050;

type ServiceCtor = grpc.ServiceClientConstructor;
type Services = { asr: ServiceCtor; tts: ServiceCtor };
let services: Services | undefined;

/** Carrega os .proto uma vez (lazy). Na Vercel eles vão junto pelo outputFileTracingIncludes. */
export function loadRivaServices(): Services {
  if (services) return services;
  const def = protoLoader.loadSync(["riva/proto/riva_asr.proto", "riva/proto/riva_tts.proto"], {
    keepCase: true,
    enums: String,
    longs: Number,
    defaults: true,
    includeDirs: [path.join(process.cwd(), "proto")],
  });
  const pkg = grpc.loadPackageDefinition(def) as unknown as {
    nvidia: { riva: { asr: { RivaSpeechRecognition: ServiceCtor }; tts: { RivaSpeechSynthesis: ServiceCtor } } };
  };
  services = { asr: pkg.nvidia.riva.asr.RivaSpeechRecognition, tts: pkg.nvidia.riva.tts.RivaSpeechSynthesis };
  return services;
}

export function rivaMetadata(functionId: string): grpc.Metadata {
  const key = apiKey();
  if (!key) throw new AIError("IA_SEM_CHAVE");
  const md = new grpc.Metadata();
  md.set("function-id", functionId);
  md.set("authorization", `Bearer ${key}`);
  return md;
}

// Um canal por serviço, reaproveitado entre chamadas (e entre requisições numa instância quente):
// evita um aperto de mão TLS a cada frase falada. O grpc-js reconecta sozinho se o canal cair.
type RivaClient = InstanceType<ServiceCtor>;
const clientes: { asr?: RivaClient; tts?: RivaClient } = {};
function client(kind: "asr" | "tts"): RivaClient {
  return (clientes[kind] ??= new (loadRivaServices()[kind])(TARGET, grpc.credentials.createSsl()));
}
/** Fecha os canais (só para scripts que precisam terminar o processo). */
export function closeRivaClients(): void {
  for (const k of ["asr", "tts"] as const) {
    clientes[k]?.close();
    delete clientes[k];
  }
}
const deadline = (ms: number) => Date.now() + ms;
const unavailable = (e: unknown) =>
  new AIError("IA_INDISPONIVEL", "riva indisponível", e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : undefined);

/** Erro de cancelamento pedido por nós (barge-in, desligar): a rota não registra como falha. */
const abortError = () => Object.assign(new Error("cancelado"), { name: "AbortError" });

/** Voz "PT-BR.Diego" → voice_name do Magpie. */
export const voiceName = (voz: string) => `Magpie-Multilingual.${voz}`;

type AsrResponse = { results?: { is_final?: boolean; alternatives?: { transcript?: string }[] }[] };

/** PCM int16 mono 16 kHz, sem cabeçalho. Devolve o texto reconhecido em pt-BR (pode ser vazio). */
export async function transcribe(pcm16k: Buffer, opts: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<string> {
  const md = rivaMetadata(asrFunctionId());
  if (opts.signal?.aborted) throw abortError();
  const c = client("asr");
  return new Promise<string>((resolve, reject) => {
    const parts: string[] = [];
    const call = c.StreamingRecognize(md, { deadline: deadline(opts.timeoutMs ?? ASR_TIMEOUT_MS) });
    let fim = false;
    const done = (fn: () => void) => {
      if (fim) return;
      fim = true;
      opts.signal?.removeEventListener("abort", onAbort);
      fn();
    };
    const onAbort = () => {
      call.cancel();
      done(() => reject(abortError()));
    };
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    call.on("data", (r: AsrResponse) => {
      for (const res of r.results ?? []) {
        const t = res.is_final ? res.alternatives?.[0]?.transcript?.trim() : "";
        if (t) parts.push(t);
      }
    });
    call.on("error", (e: Error) => done(() => reject(unavailable(e))));
    call.on("end", () => done(() => resolve(parts.join(" "))));
    call.write({
      streaming_config: {
        config: {
          encoding: "LINEAR_PCM",
          sample_rate_hertz: 16000,
          audio_channel_count: 1,
          language_code: IDIOMA,
          max_alternatives: 1,
          enable_automatic_punctuation: true,
        },
        interim_results: false,
      },
    });
    for (let i = 0; i < pcm16k.length; i += CHUNK_BYTES) call.write({ audio_content: pcm16k.subarray(i, i + CHUNK_BYTES) });
    call.end();
  });
}

/** Pedaços de PCM int16 mono 22050 Hz da frase, falada em pt-BR com a voz pedida. */
export async function* synthesize(text: string, voz: string, signal?: AbortSignal): AsyncIterable<Buffer> {
  if (!isVozId(voz)) throw new AIError("IA_INDISPONIVEL", "voz inválida");
  const md = rivaMetadata(ttsFunctionId());
  let call: grpc.ClientDuplexStream<unknown, unknown> | undefined;
  const onAbort = () => call?.cancel();
  try {
    if (signal?.aborted) throw abortError();
    signal?.addEventListener("abort", onAbort, { once: true });
    const c = client("tts");
    // No .proto, SynthesizeOnline é bidirecional: manda um único pedido e fecha o envio.
    const stream: grpc.ClientDuplexStream<unknown, unknown> = c.SynthesizeOnline(md, { deadline: deadline(TTS_TIMEOUT_MS) });
    call = stream;
    stream.write({
      text,
      language_code: IDIOMA,
      encoding: "LINEAR_PCM",
      sample_rate_hz: TTS_RATE,
      voice_name: voiceName(voz),
    });
    stream.end();
    for await (const r of stream as AsyncIterable<{ audio?: Buffer }>) if (r.audio?.length) yield Buffer.from(r.audio);
  } catch (e) {
    if (signal?.aborted) throw abortError();
    throw e instanceof AIError ? e : unavailable(e);
  } finally {
    signal?.removeEventListener("abort", onAbort);
    call?.cancel();
  }
}

export type SynthesisConfig = { model_config?: { parameters?: Record<string, string> }[] };

/** Ids "LOCALE.Nome" (e "LOCALE.Nome.Emoção") encontrados nos parâmetros do GetRivaSynthesisConfig. PT-BR primeiro. */
export function parseVoices(res: SynthesisConfig): string[] {
  const ids = new Set<string>();
  for (const m of res.model_config ?? []) {
    for (const v of Object.values(m.parameters ?? {})) {
      for (const hit of String(v).matchAll(/\b([A-Z]{2}-[A-Z]{2})\.([A-Za-z]{2,20})(?:\.([A-Za-z]{2,20}))?\b/g)) {
        const id = hit[3] ? `${hit[1]}.${hit[2]}.${hit[3]}` : `${hit[1]}.${hit[2]}`;
        if (isVozId(id)) ids.add(id);
      }
    }
  }
  const pt = (id: string) => (id.startsWith("PT-BR.") ? 0 : 1);
  return [...ids].sort((a, b) => pt(a) - pt(b) || a.localeCompare(b));
}

/** Todas as vozes que o Magpie anuncia. */
export function listVoices(): Promise<string[]> {
  const md = rivaMetadata(ttsFunctionId());
  const c = client("tts");
  return new Promise((resolve, reject) => {
    c.GetRivaSynthesisConfig({}, md, { deadline: deadline(TTS_TIMEOUT_MS) }, (err: Error | null, res: SynthesisConfig) => {
      if (err) return reject(unavailable(err));
      resolve(parseVoices(res ?? {}));
    });
  });
}
