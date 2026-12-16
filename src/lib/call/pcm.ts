// Utilidades puras de áudio do navegador (sem acesso a window): base64, duração de WAV, reamostragem.

/** base64 → bytes (atob existe no navegador e no Node 16+). */
export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Duração (ms) de um WAV PCM 16 bits mono a `rate` Hz, pelo tamanho (cabeçalho de 44 bytes do encodeWav). */
export function wavDurationMs(wav: Uint8Array, rate = 16000): number {
  return Math.max(0, ((wav.length - 44) / 2 / rate) * 1000);
}

/** Reduz a taxa por média de blocos (suficiente para fala; usado no teste de transcrição do diagnóstico). */
export function downsample(input: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return input;
  const ratio = from / to;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * ratio);
    const b = Math.min(input.length, Math.floor((i + 1) * ratio));
    let s = 0;
    for (let j = a; j < b; j++) s += input[j];
    out[i] = b > a ? s / (b - a) : 0;
  }
  return out;
}

/** RMS de um bloco de amostras (0..1). */
export function rms(buf: Float32Array): number {
  if (!buf.length) return 0;
  let s = 0;
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / buf.length);
}
