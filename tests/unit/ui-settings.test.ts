import { describe, expect, it } from "vitest";
import {
  CFG_KEY,
  CODIGO_KEY,
  SANTA_ID,
  SETTINGS_PADRAO,
  comVozEmUso,
  lerCodigo,
  lerSettings,
  paraCallOptions,
  paraConversaCfg,
  parseSettings,
  salvarCodigo,
  salvarSettings,
  vozEmUso,
  type Settings,
} from "@/lib/settings";
import { SILENCIO_MAX_MS, TOM_MAX, TOM_MIN } from "@/lib/vozes";

const memoria = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
};

const foto = { id: "p-1", nome: "Vovó Lúcia", descricao: "A avó do Lucas", jeito: "fala devagar", local: "Casa da vovó", voz: "PT-BR.Louise", tom: 1 };

describe("settings: padrões e leitura tolerante", () => {
  it("sem nada guardado, usa os padrões", () => {
    expect(parseSettings(null)).toEqual(SETTINGS_PADRAO);
    expect(parseSettings(undefined)).toEqual(SETTINGS_PADRAO);
    expect(parseSettings("")).toEqual(SETTINGS_PADRAO);
  });
  it("padrões do plano: tom 0,88, silêncio 1,1 s, interromper ligado, legendas desligadas", () => {
    expect(SETTINGS_PADRAO.tom).toBe(0.88);
    expect(SETTINGS_PADRAO.silencioMs).toBe(1100);
    expect(SETTINGS_PADRAO.interromper).toBe(true);
    expect(SETTINGS_PADRAO.legendas).toBe(false);
    expect(SETTINGS_PADRAO.voz).toBe("PT-BR.Diego");
    expect(SETTINGS_PADRAO.personagemId).toBe(SANTA_ID);
  });
  it("JSON quebrado ou de tipo errado não derruba", () => {
    for (const ruim of ["{", "[]", "123", "null", '"texto"', '{"nome": 5, "personagens": 7}']) {
      const s = parseSettings(ruim);
      expect(s.personagemId).toBe(SANTA_ID);
      expect(Array.isArray(s.personagens)).toBe(true);
      expect(typeof s.nome).toBe("string");
    }
  });
  it("aceita números como texto e limita faixas", () => {
    const s = parseSettings(JSON.stringify({ tom: "0,5", silencioMs: 99999, idade: 7 }));
    expect(s.tom).toBe(TOM_MIN);
    expect(s.silencioMs).toBe(SILENCIO_MAX_MS);
    expect(s.idade).toBe("7");
    expect(parseSettings(JSON.stringify({ tom: 9 })).tom).toBe(TOM_MAX);
    expect(parseSettings(JSON.stringify({ tom: "0.9" })).tom).toBe(0.9);
  });
  it("voz inválida volta para a padrão", () => {
    expect(parseSettings(JSON.stringify({ voz: "qualquer coisa" })).voz).toBe("PT-BR.Diego");
    expect(parseSettings(JSON.stringify({ voz: "EN-US.Leo" })).voz).toBe("EN-US.Leo");
  });
  it("ignora campos desconhecidos e corta textos longos", () => {
    const s = parseSettings(JSON.stringify({ nome: "x".repeat(100), futuro: true }));
    expect(s.nome.length).toBe(40);
    expect("futuro" in s).toBe(false);
  });
  it("descarta personagens inválidos, repetidos e o id reservado; selecionado inexistente vira Papai Noel", () => {
    const s = parseSettings(
      JSON.stringify({
        personagemId: "sumiu",
        personagens: [foto, { ...foto, nome: "repetido" }, { id: SANTA_ID, nome: "x" }, { id: "p-2", nome: "" }, "lixo", null, { id: "p-3", nome: "Fada" }],
      }),
    );
    expect(s.personagens.map((p) => p.id)).toEqual(["p-1", "p-3"]);
    expect(s.personagemId).toBe(SANTA_ID);
    expect(s.personagens[1].tom).toBe(1);
    expect(s.personagens[1].voz).toBe("PT-BR.Diego");
  });
  it("mantém o personagem selecionado quando ele existe", () => {
    expect(parseSettings(JSON.stringify({ personagemId: "p-1", personagens: [foto] })).personagemId).toBe("p-1");
  });
});

describe("settings: armazenamento", () => {
  it("salva e lê de volta", () => {
    const st = memoria();
    const s: Settings = { ...SETTINGS_PADRAO, nome: "Lucas", personagens: [foto], personagemId: "p-1" };
    salvarSettings(s, st);
    expect(st.m.has(CFG_KEY)).toBe(true);
    expect(lerSettings(st)).toEqual(s);
  });
  it("storage que lança erro não quebra", () => {
    const boom = () => {
      throw new Error("bloqueado");
    };
    const ruim = { getItem: boom, setItem: boom, removeItem: boom };
    expect(lerSettings(ruim)).toEqual(SETTINGS_PADRAO);
    expect(() => salvarSettings(SETTINGS_PADRAO, ruim)).not.toThrow();
    expect(lerCodigo(ruim)).toBe("");
    expect(() => salvarCodigo("abc", ruim)).not.toThrow();
  });
  it("código de acesso: guarda e apaga", () => {
    const st = memoria();
    salvarCodigo("teste123", st);
    expect(st.m.get(CODIGO_KEY)).toBe("teste123");
    expect(lerCodigo(st)).toBe("teste123");
    salvarCodigo("", st);
    expect(lerCodigo(st)).toBe("");
  });
});

describe("settings: o que vai ao servidor", () => {
  it("Papai Noel: criança, missão e personagem sem campos extras", () => {
    const cfg = paraConversaCfg({ ...SETTINGS_PADRAO, nome: " Lucas ", idade: "5", familia: "mamãe", detalhes: "ama dinossauros", missao: " comer " });
    expect(cfg).toEqual({ crianca: { nome: "Lucas", idade: "5", familia: "mamãe", detalhes: "ama dinossauros" }, missao: "comer", personagem: { tipo: "papai-noel" } });
  });
  it("campos vazios ficam de fora e nome vazio vira 'amiguinho'", () => {
    const cfg = paraConversaCfg(SETTINGS_PADRAO);
    expect(cfg.crianca).toEqual({ nome: "amiguinho" });
    expect(cfg.missao).toBe("");
  });
  it("personagem com foto manda só nome, descrição, jeito e local", () => {
    const cfg = paraConversaCfg({ ...SETTINGS_PADRAO, nome: "Lucas", personagens: [foto], personagemId: "p-1" });
    expect(cfg.personagem).toEqual({ tipo: "foto", nome: "Vovó Lúcia", descricao: "A avó do Lucas", jeito: "fala devagar", local: "Casa da vovó" });
    const serial = JSON.stringify(cfg);
    expect(serial).not.toContain("p-1");
    expect(serial).not.toContain("Louise");
    expect(serial).not.toMatch(/blob:|data:/);
  });
  it("jeito e local vazios não são enviados", () => {
    const cfg = paraConversaCfg({ ...SETTINGS_PADRAO, personagens: [{ ...foto, jeito: " ", local: "" }], personagemId: "p-1" });
    expect(cfg.personagem).toEqual({ tipo: "foto", nome: "Vovó Lúcia", descricao: "A avó do Lucas" });
  });
  it("voz e tom vêm do personagem selecionado", () => {
    const base: Settings = { ...SETTINGS_PADRAO, personagens: [foto] };
    expect(vozEmUso(base)).toEqual({ voz: "PT-BR.Diego", tom: 0.88 });
    expect(vozEmUso({ ...base, personagemId: "p-1" })).toEqual({ voz: "PT-BR.Louise", tom: 1 });
    const o = paraCallOptions({ ...base, personagemId: "p-1", silencioMs: 1500, interromper: false }, "cod");
    expect(o).toMatchObject({ codigo: "cod", voz: "PT-BR.Louise", tom: 1, silencioMs: 1500, interromper: false });
  });
  it("comVozEmUso grava no personagem certo", () => {
    const base: Settings = { ...SETTINGS_PADRAO, personagens: [foto] };
    expect(comVozEmUso(base, { tom: 0.8 }).tom).toBe(0.8);
    const f = comVozEmUso({ ...base, personagemId: "p-1" }, { voz: "PT-BR.Isabela" });
    expect(f.personagens[0].voz).toBe("PT-BR.Isabela");
    expect(f.voz).toBe("PT-BR.Diego");
  });
});
