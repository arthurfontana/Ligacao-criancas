import { describe, expect, it } from "vitest";
import { pickDevVoice } from "@/lib/call/device-voice";
import { liveSupported, shouldInterrupt, VAD } from "@/lib/call/engine";
import { base64ToBytes, downsample, rms, wavDurationMs } from "@/lib/call/pcm";
import { JINGLE, RING_MS } from "@/lib/call/sounds";
import { encodeWav } from "@/lib/wav";

describe("engine (partes puras)", () => {
  it("shouldInterrupt: só com áudio saindo, barge-in ligado e fala >= 350 ms", () => {
    expect(VAD.bargeInMs).toBe(350);
    expect(shouldInterrupt({ audible: true, bargeIn: true, speechMs: 350 })).toBe(true);
    expect(shouldInterrupt({ audible: true, bargeIn: true, speechMs: 349 })).toBe(false);
    expect(shouldInterrupt({ audible: true, bargeIn: false, speechMs: 5000 })).toBe(false);
    expect(shouldInterrupt({ audible: false, bargeIn: true, speechMs: 5000 })).toBe(false);
  });
  it("liveSupported é false sem window (Node)", () => {
    expect(liveSupported()).toBe(false);
  });
  it("toque: Jingle Bells com 11 notas, ~3,1 s por volta", () => {
    expect(JINGLE).toHaveLength(11);
    expect(RING_MS).toBe(3050);
  });
});

describe("pickDevVoice", () => {
  it("prefere pt-BR masculina, depois pt-BR, depois português", () => {
    const vs = [
      { name: "Google US", lang: "en-US" },
      { name: "Joana", lang: "pt-PT" },
      { name: "Luciana", lang: "pt-BR" },
      { name: "Felipe", lang: "pt-BR" },
    ];
    expect(pickDevVoice(vs)?.name).toBe("Felipe");
    expect(pickDevVoice(vs.slice(0, 3))?.name).toBe("Luciana");
    expect(pickDevVoice(vs.slice(0, 2))?.name).toBe("Joana");
    expect(pickDevVoice(vs.slice(0, 1))).toBeNull();
  });
});

describe("pcm", () => {
  it("duração do WAV, base64, RMS e redução de taxa", () => {
    expect(wavDurationMs(encodeWav(new Float32Array(16000), 16000))).toBe(1000);
    expect([...base64ToBytes("AQID")]).toEqual([1, 2, 3]);
    expect(rms(new Float32Array([0.5, -0.5]))).toBeCloseTo(0.5);
    expect(downsample(new Float32Array(48000).fill(0.2), 48000, 16000)).toHaveLength(16000);
  });
});
