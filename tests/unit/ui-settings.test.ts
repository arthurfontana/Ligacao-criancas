import { describe, expect, it } from "vitest";
import {
  CFG_KEY,
  CODIGO_KEY,
  SANTA_ID,
  SANTA_REAL_ID,
  SETTINGS_PADRAO,
  comVozEmUso,
  ehSantaRealista,
  localDe,
  nomeDoPersonagem,
  personagemSelecionado,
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
import { VELOCIDADE_MAX, VELOCIDADE_MIN } from "@/lib/vozes";

const memoria = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
};

const foto = { id: "p-1", nome: "Vovó Lúcia", descricao: "A avó do Lucas", jeito: "fala devagar", local: "Casa da vovó", voz: "marin", velocidade: 1, animar: true, tem3d: false };

describe("settings: padrões e leitura tolerante", () => {
  it("sem nada guardado, usa os padrões", () => {
    expect(parseSettings(null)).toEqual(SETTINGS_PADRAO);
    expect(parseSettings(undefined)).toEqual(SETTINGS_PADRAO);
    expect(parseSettings("")).toEqual(SETTINGS_PADRAO);
  });
  it("padrões: voz cedar a 0,95, bem paciente, interromper ligado, legendas desligadas", () => {
    expect(SETTINGS_PADRAO.voz).toBe("cedar");
    expect(SETTINGS_PADRAO.velocidade).toBe(0.95);
    expect(SETTINGS_PADRAO.paciencia).toBe("alta");
    expect(SETTINGS_PADRAO.interromper).toBe(true);
    expect(SETTINGS_PADRAO.vivaVoz).toBe(true);
    // no viva-voz a sessão não interrompe o personagem
    expect(paraCallOptions(SETTINGS_PADRAO, "c")).toMatchObject({ vivaVoz: true, voz: { interromper: false } });
    expect(SETTINGS_PADRAO.legendas).toBe(false);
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
    const s = parseSettings(JSON.stringify({ velocidade: "0,5", paciencia: "qualquer", idade: 7 }));
    expect(s.velocidade).toBe(VELOCIDADE_MIN);
    expect(s.paciencia).toBe("alta");
    expect(s.idade).toBe("7");
    expect(parseSettings(JSON.stringify({ velocidade: 9 })).velocidade).toBe(VELOCIDADE_MAX);
    expect(parseSettings(JSON.stringify({ velocidade: "1.1", paciencia: "baixa" }))).toMatchObject({ velocidade: 1.1, paciencia: "baixa" });
  });
  it("voz inválida ou antiga (NVIDIA) volta para a padrão; voz personalizada da OpenAI é aceita", () => {
    expect(parseSettings(JSON.stringify({ voz: "qualquer coisa" })).voz).toBe("cedar");
    expect(parseSettings(JSON.stringify({ voz: "PT-BR.Diego", tom: 0.88, silencioMs: 1100 })).voz).toBe("cedar");
    expect(parseSettings(JSON.stringify({ voz: "ash" })).voz).toBe("ash");
    expect(parseSettings(JSON.stringify({ voz: "voice_abc123" })).voz).toBe("voice_abc123");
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
    expect(s.personagens[1].velocidade).toBe(1);
    expect(s.personagens[1].voz).toBe("marin");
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
    expect(serial).not.toContain("marin");
    expect(serial).not.toMatch(/blob:|data:/);
  });
  it("jeito e local vazios não são enviados", () => {
    const cfg = paraConversaCfg({ ...SETTINGS_PADRAO, personagens: [{ ...foto, jeito: " ", local: "" }], personagemId: "p-1" });
    expect(cfg.personagem).toEqual({ tipo: "foto", nome: "Vovó Lúcia", descricao: "A avó do Lucas" });
  });
  it("voz e velocidade vêm do personagem selecionado", () => {
    const base: Settings = { ...SETTINGS_PADRAO, personagens: [foto] };
    expect(vozEmUso(base)).toEqual({ voz: "cedar", velocidade: 0.95 });
    expect(vozEmUso({ ...base, personagemId: "p-1" })).toEqual({ voz: "marin", velocidade: 1 });
    const o = paraCallOptions({ ...base, personagemId: "p-1", paciencia: "media", interromper: false }, "cod");
    expect(o).toMatchObject({ codigo: "cod", voz: { voz: "marin", velocidade: 1, paciencia: "media", interromper: false } });
  });
  it("comVozEmUso grava no personagem certo", () => {
    const base: Settings = { ...SETTINGS_PADRAO, personagens: [foto] };
    expect(comVozEmUso(base, { velocidade: 0.85 }).velocidade).toBe(0.85);
    const f = comVozEmUso({ ...base, personagemId: "p-1" }, { voz: "coral" });
    expect(f.personagens[0].voz).toBe("coral");
    expect(f.voz).toBe("cedar");
  });
});

describe("settings: Papai Noel realista e foto viva", () => {
  it("padrões novos", () => {
    expect(SETTINGS_PADRAO.santaReal3d).toBe(false);
    expect(SANTA_REAL_ID).toBe("papai-noel-realista");
  });
  it("aceita o id do Papai Noel realista como selecionado e como id reservado", () => {
    const s = parseSettings(JSON.stringify({ personagemId: SANTA_REAL_ID, santaReal3d: true, personagens: [{ ...foto, id: SANTA_REAL_ID }, foto] }));
    expect(s.personagemId).toBe(SANTA_REAL_ID);
    expect(s.santaReal3d).toBe(true);
    expect(s.personagens.map((p) => p.id)).toEqual(["p-1"]);
    expect(ehSantaRealista(s)).toBe(true);
    expect(ehSantaRealista(SETTINGS_PADRAO)).toBe(false);
  });
  it("santaReal3d de tipo errado vira falso", () => {
    expect(parseSettings(JSON.stringify({ santaReal3d: "sim" })).santaReal3d).toBe(false);
  });
  it("personagens antigos ganham animar ligado e tem3d desligado", () => {
    const { animar, tem3d, ...antigo } = foto;
    void animar;
    void tem3d;
    const s = parseSettings(JSON.stringify({ personagens: [antigo, { ...foto, id: "p-2", animar: false, tem3d: true }, { ...foto, id: "p-3", animar: "x", tem3d: 1 }] }));
    expect(s.personagens[0]).toMatchObject({ animar: true, tem3d: false });
    expect(s.personagens[1]).toMatchObject({ animar: false, tem3d: true });
    expect(s.personagens[2]).toMatchObject({ animar: true, tem3d: false });
  });
  it("o realista tem a mesma persona, voz e local do Papai Noel e não é 'personagem com foto'", () => {
    const s: Settings = { ...SETTINGS_PADRAO, nome: "Lucas", personagemId: SANTA_REAL_ID, voz: "ash", velocidade: 1.1 };
    expect(personagemSelecionado(s)).toBeNull();
    expect(paraConversaCfg(s).personagem).toEqual({ tipo: "papai-noel" });
    expect(nomeDoPersonagem(s)).toBe("Papai Noel");
    expect(localDe(s)).toBe("Polo Norte");
    expect(vozEmUso(s)).toEqual({ voz: "ash", velocidade: 1.1 });
    expect(comVozEmUso(s, { voz: "coral" }).voz).toBe("coral");
  });
});
