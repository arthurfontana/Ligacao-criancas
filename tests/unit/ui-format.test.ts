import { describe, expect, it } from "vitest";
import { fmt, fmtDuracao, fmtNum } from "@/lib/format";

describe("fmt (cronômetro)", () => {
  it("formata mm:ss", () => {
    expect(fmt(0)).toBe("00:00");
    expect(fmt(999)).toBe("00:00");
    expect(fmt(1000)).toBe("00:01");
    expect(fmt(65_000)).toBe("01:05");
    expect(fmt(10 * 60_000)).toBe("10:00");
  });
  it("passa de 59 minutos sem quebrar", () => {
    expect(fmt(3_725_000)).toBe("62:05");
  });
  it("ignora valores inválidos", () => {
    expect(fmt(-5)).toBe("00:00");
    expect(fmt(NaN)).toBe("00:00");
    expect(fmt(Infinity)).toBe("00:00");
  });
});

describe("fmtDuracao", () => {
  it("fala por extenso", () => {
    expect(fmtDuracao(45_000)).toBe("45 segundos");
    expect(fmtDuracao(1000)).toBe("1 segundo");
    expect(fmtDuracao(60_000)).toBe("1 minuto");
    expect(fmtDuracao(192_000)).toBe("3 minutos e 12 segundos");
    expect(fmtDuracao(0)).toBe("0 segundos");
  });
});

describe("fmtNum", () => {
  it("usa vírgula", () => {
    expect(fmtNum(0.88)).toBe("0,88");
    expect(fmtNum(1.1, 1)).toBe("1,1");
    expect(fmtNum(59.4, 0)).toBe("59");
  });
});
