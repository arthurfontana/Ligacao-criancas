import { describe, expect, it } from "vitest";
import { viewFor } from "@/lib/scene/view";

describe("viewFor (enquadramento)", () => {
  it("celular em retrato: largura mínima 300 e altura até 700", () => {
    const v = viewFor(390 / 844);
    expect(v.W).toBeGreaterThanOrEqual(300);
    expect(v.H).toBeLessThanOrEqual(700 + 0.001);
    expect(v.W / v.H).toBeCloseTo(390 / 844, 5);
  });

  it("computador em paisagem 16:9: altura 480", () => {
    const v = viewFor(16 / 9);
    expect(Math.round(v.H)).toBe(480);
    expect(v.W / v.H).toBeCloseTo(16 / 9, 5);
  });

  it("sempre mantém a proporção da tela", () => {
    for (const a of [0.3, 0.46, 0.56, 0.75, 1, 1.33, 1.78, 2.4]) {
      const v = viewFor(a);
      expect(v.W / v.H).toBeCloseTo(a, 5);
      expect(v.W).toBeGreaterThanOrEqual(300 - 0.001);
    }
  });

  it("retrato muito estreito aumenta a altura para manter 300 de largura", () => {
    const v = viewFor(0.3);
    expect(v.W).toBe(300);
    expect(v.H).toBeCloseTo(1000, 3);
  });

  it("aspecto inválido não quebra", () => {
    for (const a of [0, -1, NaN, Infinity]) {
      const v = viewFor(a);
      expect(Number.isFinite(v.W) && Number.isFinite(v.H)).toBe(true);
      expect(v.W).toBeGreaterThan(0);
    }
  });
});
