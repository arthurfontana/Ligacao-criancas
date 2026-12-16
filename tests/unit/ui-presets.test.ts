import { describe, expect, it } from "vitest";
import { PRESETS, juntarMissao, textoDoPreset, trocarNome } from "@/lib/presets";

describe("presets", () => {
  it("tem os 7 atalhos da referência", () => {
    expect(PRESETS.map((p) => p.rotulo)).toEqual([
      "Pedido de presente",
      "Comer direitinho",
      "Respeitar papai e mamãe",
      "Dormir na hora",
      "Escovar os dentes",
      "Arrumar os brinquedos",
      "Só bater papo",
    ]);
  });

  it("troca {n} pelo nome, em todas as ocorrências", () => {
    expect(trocarNome("{n} e {n}", "Lucas")).toBe("Lucas e Lucas");
    expect(PRESETS.every((p) => !trocarNome(p.texto, "Lucas").includes("{n}"))).toBe(true);
  });

  it("sem nome usa 'a criança'", () => {
    expect(trocarNome("Fale com {n}.", "  ")).toBe("Fale com a criança.");
  });

  it("para personagem de foto, troca 'Papai Noel' pelo nome dele e evita falar de Natal no bate-papo", () => {
    const comer = textoDoPreset(PRESETS[1], "Lucas", "Vovó Lúcia");
    expect(comer.startsWith("Vovó Lúcia, Lucas não está comendo")).toBe(true);
    expect(comer).not.toContain("Papai Noel");
    const papo = textoDoPreset(PRESETS[6], "Lucas", "Vovó Lúcia");
    expect(papo).not.toContain("Noel");
    expect(papo).toContain("Lucas");
  });

  it("sem personagem de foto mantém o texto do Papai Noel", () => {
    expect(textoDoPreset(PRESETS[0], "Ana").startsWith("Papai Noel, conversa com Ana")).toBe(true);
  });

  it("juntarMissao acrescenta em nova linha e não repete", () => {
    expect(juntarMissao("", "A")).toBe("A");
    expect(juntarMissao("  B  ", "A")).toBe("B\nA");
    expect(juntarMissao("B\nA", "A")).toBe("B\nA");
  });
});
