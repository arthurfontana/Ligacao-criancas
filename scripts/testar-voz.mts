/**
 * Teste REAL da NVIDIA no PC (sem o navegador): vozes, voz em pt-BR, resposta em fluxo e transcrição.
 * Lê as variáveis NVIDIA_* do .env.local (nunca imprime valores). Uso:
 *   npx tsx --conditions=react-server scripts/testar-voz.mts [fala-16k.wav]
 * Sem WAV, a transcrição é testada com a própria voz sintetizada (reamostrada para 16 kHz).
 */
import { readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

try {
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^(NVIDIA_[A-Z_]+|SANTA_[A-Z_]+)=(.*)$/);
    if (m) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, "");
  }
} catch {
  console.error("Crie o .env.local com NVIDIA_API_KEY (veja o .env.example).");
  process.exit(1);
}
if (!process.env.NVIDIA_API_KEY) {
  console.error("Falta NVIDIA_API_KEY no .env.local.");
  process.exit(1);
}

const { listVoices, synthesize, transcribe, closeRivaClients } = await import("../src/lib/server/riva");
const { streamReply } = await import("../src/lib/server/nvidia");
const { openingMessages } = await import("../src/lib/server/prompts");
const { santaVoice, liveModels, asrFunctionId } = await import("../src/lib/server/env");
const { encodeWav, parseWav, pcm16ToFloat32 } = await import("../src/lib/wav");

console.log(`Modelo: ${liveModels().join(", ")} · transcrição: ${asrFunctionId()} · voz: ${santaVoice()}`);

let t0 = Date.now();
try {
  const vozes = await listVoices();
  console.log(`Vozes (${Date.now() - t0} ms): ${vozes.filter((v) => v.startsWith("PT-BR")).join(", ") || "(nenhuma PT-BR!)"} · total ${vozes.length}`);
} catch (e) {
  console.log("Vozes: falhou", (e as { status?: unknown }).status ?? "");
}

t0 = Date.now();
let primeiro = -1;
let texto = "";
const cfg = { crianca: { nome: "Lucas", idade: "5" }, missao: "", personagem: { tipo: "papai-noel" as const } };
for await (const p of streamReply(openingMessages(cfg), { maxTokens: 220 })) {
  if (primeiro < 0) primeiro = Date.now() - t0;
  texto += p;
}
console.log(`Texto: 1º pedaço ${primeiro} ms, total ${Date.now() - t0} ms, ${texto.length} caracteres`);

t0 = Date.now();
primeiro = -1;
const chunks: Buffer[] = [];
for await (const c of synthesize("Ho, ho, ho! Olá, Lucas! Que alegria falar com você. Como você está?", santaVoice())) {
  if (primeiro < 0) primeiro = Date.now() - t0;
  chunks.push(c);
}
const pcm = Buffer.concat(chunks);
console.log(`Voz: 1º pedaço ${primeiro} ms, total ${Date.now() - t0} ms, ${(pcm.length / 2 / 22050).toFixed(2)} s de áudio`);
const saida = path.join(os.tmpdir(), "ligacao-voz-teste.wav");
writeFileSync(saida, encodeWav(pcm16ToFloat32(pcm), 22050));
console.log("Voz salva em", saida);

// Transcrição: WAV dado, ou a voz acima reamostrada para 16 kHz.
let pcm16k: Buffer;
if (process.argv[2]) {
  const { sampleRate, pcm: p } = parseWav(readFileSync(path.resolve(process.argv[2])));
  if (sampleRate !== 16000) throw new Error("O WAV precisa ser de 16 kHz mono 16 bits.");
  pcm16k = Buffer.from(p.buffer, p.byteOffset, p.byteLength);
} else {
  const src = pcm16ToFloat32(pcm);
  const n = Math.floor((src.length * 16000) / 22050);
  const dst = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 22050) / 16000;
    const k = Math.floor(x);
    dst[i] = src[k] + ((src[k + 1] ?? src[k]) - src[k]) * (x - k);
  }
  const wav = encodeWav(dst, 16000);
  pcm16k = Buffer.from(wav.subarray(44));
}
t0 = Date.now();
const ouvido = await transcribe(pcm16k);
console.log(`Transcrição pt-BR (${Date.now() - t0} ms): ${ouvido ? `"${ouvido}"` : "(vazia)"}`);
closeRivaClients();
