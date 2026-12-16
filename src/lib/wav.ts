// WAV PCM 16 bits mono (copiado do Business Result). Puro (Uint8Array/DataView): roda no servidor e no navegador.

const tag = (b: Uint8Array, o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const out = new Uint8Array(44 + samples.length * 2);
  const dv = new DataView(out.buffer);
  const put = (o: number, s: string) => [...s].forEach((c, i) => (out[o + i] = c.charCodeAt(0)));
  put(0, "RIFF");
  dv.setUint32(4, 36 + samples.length * 2, true);
  put(8, "WAVE");
  put(12, "fmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); // PCM
  dv.setUint16(22, 1, true); // mono
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  put(36, "data");
  dv.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    dv.setInt16(44 + i * 2, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
  }
  return out;
}

export function parseWav(buf: Uint8Array): { sampleRate: number; pcm: Uint8Array } {
  if (buf.length < 12 || tag(buf, 0) !== "RIFF" || tag(buf, 8) !== "WAVE") throw new Error("Não é um WAV.");
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let sampleRate = 0;
  let fmtOk = false;
  let o = 12;
  while (o + 8 <= buf.length) {
    const id = tag(buf, o);
    const size = dv.getUint32(o + 4, true);
    const body = o + 8;
    if (id === "fmt ") {
      if (size < 16 || body + 16 > buf.length) throw new Error("Cabeçalho fmt inválido.");
      if (dv.getUint16(body, true) !== 1) throw new Error("WAV precisa ser PCM.");
      if (dv.getUint16(body + 2, true) !== 1) throw new Error("WAV precisa ser mono.");
      if (dv.getUint16(body + 14, true) !== 16) throw new Error("WAV precisa ser de 16 bits.");
      sampleRate = dv.getUint32(body + 4, true);
      fmtOk = true;
    } else if (id === "data") {
      if (!fmtOk) throw new Error("WAV sem fmt antes de data.");
      const end = Math.min(body + size, buf.length);
      return { sampleRate, pcm: buf.subarray(body, body + ((end - body) & ~1)) };
    }
    o = body + size + (size & 1); // chunks são alinhados em 2 bytes
  }
  throw new Error("WAV sem chunk data.");
}

export function pcm16ToFloat32(pcm: Uint8Array): Float32Array {
  const dv = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const out = new Float32Array(pcm.byteLength >> 1);
  for (let i = 0; i < out.length; i++) out[i] = dv.getInt16(i * 2, true) / 32768;
  return out;
}
