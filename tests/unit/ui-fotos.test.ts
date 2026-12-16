import { describe, expect, it } from "vitest";
import { dimensoesReduzidas } from "@/lib/fotos";

describe("dimensoesReduzidas", () => {
  it("não amplia nem mexe em fotos pequenas", () => {
    expect(dimensoesReduzidas(800, 600)).toEqual({ w: 800, h: 600 });
    expect(dimensoesReduzidas(1600, 1600)).toEqual({ w: 1600, h: 1600 });
  });
  it("reduz paisagem pelo maior lado (largura)", () => {
    expect(dimensoesReduzidas(4000, 3000)).toEqual({ w: 1600, h: 1200 });
  });
  it("reduz retrato pelo maior lado (altura)", () => {
    expect(dimensoesReduzidas(3024, 4032)).toEqual({ w: 1200, h: 1600 });
  });
  it("aceita outro limite", () => {
    expect(dimensoesReduzidas(1000, 500, 200)).toEqual({ w: 200, h: 100 });
  });
  it("nunca devolve zero", () => {
    const r = dimensoesReduzidas(10000, 1);
    expect(r.w).toBe(1600);
    expect(r.h).toBe(1);
    expect(dimensoesReduzidas(0, 0)).toEqual({ w: 1, h: 1 });
  });
});
