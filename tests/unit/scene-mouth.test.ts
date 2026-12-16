import { describe, expect, it } from "vitest";
import {
  MOUTH_CEIL,
  MOUTH_FLOOR,
  MOUTH_REST,
  createMouthDriver,
  mouthStep,
  mouthTarget,
} from "@/lib/scene/mouth";

describe("mouthTarget (volume RMS → abertura)", () => {
  it("silêncio e ruído abaixo do piso mantêm a boca fechada", () => {
    expect(mouthTarget(0)).toBe(0);
    expect(mouthTarget(0.005)).toBe(0);
    expect(mouthTarget(MOUTH_FLOOR)).toBe(0);
  });

  it("valores inválidos fecham a boca", () => {
    expect(mouthTarget(NaN)).toBe(0);
    expect(mouthTarget(-1)).toBe(0);
    expect(mouthTarget(Infinity)).toBe(0);
  });

  it("volume de fala abre a boca, e cresce com o volume", () => {
    const baixo = mouthTarget(0.03);
    const medio = mouthTarget(0.06);
    expect(baixo).toBeGreaterThan(0.2);
    expect(medio).toBeGreaterThan(baixo);
    expect(mouthTarget(MOUTH_CEIL)).toBeCloseTo(1, 5);
  });

  it("satura em 1 para volume alto", () => {
    expect(mouthTarget(0.5)).toBe(1);
    expect(mouthTarget(1)).toBe(1);
  });

  it("logo acima do piso a abertura começa de baixo (sem salto)", () => {
    expect(mouthTarget(MOUTH_FLOOR + 0.0005)).toBeLessThan(0.15);
  });
});

describe("mouthStep (suavizado)", () => {
  it("ataque rápido: abre mais da metade em 30 ms", () => {
    expect(mouthStep(0, 1, 30)).toBeGreaterThan(0.6);
    expect(mouthStep(0, 1, 120)).toBeGreaterThan(0.97);
  });

  it("soltura de ~80 ms: cai a ~37% em 80 ms e fecha em ~400 ms", () => {
    const v80 = mouthStep(1, 0, 80);
    expect(v80).toBeGreaterThan(0.3);
    expect(v80).toBeLessThan(0.45);
    expect(mouthStep(1, 0, 400)).toBeLessThan(0.02);
  });

  it("soltura é mais lenta que o ataque", () => {
    expect(1 - mouthStep(1, 0, 30)).toBeLessThan(mouthStep(0, 1, 30));
  });

  it("não depende da taxa de quadros (4 × 20 ms ≈ 1 × 80 ms)", () => {
    let v = 1;
    for (let i = 0; i < 4; i++) v = mouthStep(v, 0, 20);
    expect(v).toBeCloseTo(mouthStep(1, 0, 80), 3);
  });

  it("dt zero ou inválido não move; encosta no alvo no fim", () => {
    expect(mouthStep(0.5, 1, 0)).toBe(0.5);
    expect(mouthStep(0.5, 1, NaN)).toBe(0.5);
    expect(mouthStep(0.5, 1, -10)).toBe(0.5);
    expect(mouthStep(0.9995, 1, 16)).toBe(1);
  });
});

describe("createMouthDriver", () => {
  const rodar = (d: ReturnType<typeof createMouthDriver>, ms: number, passo = 16) => {
    let o = d.open();
    for (let t = 0; t < ms; t += passo) o = d.update(t, passo);
    return o;
  };

  it("sem fonte fica no repouso", () => {
    const d = createMouthDriver();
    expect(rodar(d, 500)).toBeCloseTo(MOUTH_REST, 2);
  });

  it("com volume abre e no silêncio fecha de volta ao repouso", () => {
    const d = createMouthDriver();
    let rms = 0.08;
    d.setSource(() => rms);
    expect(rodar(d, 300)).toBeGreaterThan(0.6);
    rms = 0;
    expect(rodar(d, 500)).toBeCloseTo(MOUTH_REST, 2);
  });

  it("piso: ruído de fundo não faz tremer", () => {
    const d = createMouthDriver();
    d.setSource(() => 0.004 + Math.random() * 0.006);
    const vistos = new Set<number>();
    for (let t = 0; t < 600; t += 16) vistos.add(Math.round(d.update(t, 16) * 1000));
    expect(Math.max(...vistos) / 1000).toBeLessThan(MOUTH_REST + 0.01);
  });

  it("fonte que lança erro vira silêncio, sem quebrar", () => {
    const d = createMouthDriver();
    d.setSource(() => {
      throw new Error("falhou");
    });
    expect(() => rodar(d, 100)).not.toThrow();
  });

  it("voz simulada mexe a boca e, desligada, volta ao repouso", () => {
    const d = createMouthDriver();
    d.setSimulated(true);
    let max = 0;
    for (let t = 0; t < 1500; t += 16) max = Math.max(max, d.update(t, 16));
    expect(max).toBeGreaterThan(0.3);
    d.setSimulated(false);
    expect(rodar(d, 600)).toBeCloseTo(MOUTH_REST, 2);
  });
});
