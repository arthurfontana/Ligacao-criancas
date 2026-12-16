import { describe, expect, it } from "vitest";
import { cleanAll, cleanText, extractTools, makeSplitter } from "@/lib/server/texto";

const run = (parts: string[], final = true) => {
  const out: string[] = [];
  const f = makeSplitter((s) => out.push(s));
  let acc = "";
  parts.forEach((p, i) => {
    acc += p;
    f(acc, final && i === parts.length - 1);
  });
  return out;
};

describe("cleanText", () => {
  it("remove emoji e asteriscos (PN.selfTest)", () => {
    expect(cleanText("Oi! *risos* 🎅 Tudo bem?", true).replace(/\s+/g, " ").trim()).toBe("Oi! Tudo bem?");
  });

  it("remove marcas de ferramenta completas e parciais", () => {
    expect(cleanText("Feliz Natal [[enc", false)).toBe("Feliz Natal ");
    expect(cleanText("Feliz Natal [FI", false)).toBe("Feliz Natal ");
    expect(cleanText("Feliz Natal [[encerrar_ligacao]]", true).trim()).toBe("Feliz Natal");
    expect(cleanText("Vou anotar. [[anotar_pedido: bola azul]] E mais?", true)).toBe("Vou anotar.  E mais?");
    expect(cleanText("Tchau [encerrar_ligacao]", true).trim()).toBe("Tchau");
    expect(cleanText("Tchau encerrar_ligacao", true).trim()).toBe("Tchau");
    expect(cleanText("Oi *ri", false)).toBe("Oi ");
    expect(cleanText("Oi [[anotar_pedido: bo", true).trim()).toBe("Oi");
  });

  it("remove raciocínio, inclusive sem fechar, e markdown simples", () => {
    expect(cleanText("<think>pensando</think>Olá!", true)).toBe("Olá!");
    expect(cleanText("Olá! <think>ainda", false)).toBe("Olá! ");
    expect(cleanText("Olá! <thi", false)).toBe("Olá! ");
    expect(cleanAll("**Oba!** Que legal.\n- um\n# Título")).toBe("Oba! Que legal. um Título");
  });

  it("o resultado parcial é prefixo do completo", () => {
    const full = "Ho, ho! *risos* Que bom [[anotar_pedido: bola]] te ouvir. 🎄 Tchau! [[encerrar_ligacao]]";
    const fim = cleanText(full, true);
    const cps = Array.from(full); // por code point: o fluxo nunca parte um emoji ao meio
    for (let i = 0; i <= cps.length; i++) expect(fim.startsWith(cleanText(cps.slice(0, i).join(""), false).trimEnd())).toBe(true);
  });
});

describe("makeSplitter", () => {
  it("divide frases durante o fluxo e fala o resto no final (PN.selfTest)", () => {
    const out: string[] = [];
    const f = makeSplitter((s) => out.push(s));
    f("Ho, ho, ho! Olá Lucas. Como vo", false);
    expect(out).toEqual(["Ho, ho, ho!", "Olá Lucas."]);
    f("Ho, ho, ho! Olá Lucas. Como você está?", true);
    expect(out).toEqual(["Ho, ho, ho!", "Olá Lucas.", "Como você está?"]);
  });

  it("não fala a marca de encerrar", () => {
    const out: string[] = [];
    const f = makeSplitter((s) => out.push(s));
    f("Tchau, meu pequeno! [[encerrar_li", false);
    f("Tchau, meu pequeno! [[encerrar_ligacao]]", true);
    expect(out).toEqual(["Tchau, meu pequeno!"]);
  });

  it("não quebra número decimal, abreviação nem reticências no meio", () => {
    expect(run(["Custa 3.", "5 moedas mágicas!"])).toEqual(["Custa 3.5 moedas mágicas!"]);
    expect(run(["O Sr. Noel chegou. Oba!"])).toEqual(["O Sr. Noel chegou.", "Oba!"]);
    expect(run(["Ho, ho... ", "que bom! Hum… Deixa eu ver."])).toEqual(["Ho, ho... que bom!", "Hum…", "Deixa eu ver."]);
  });

  it("espera a próxima letra depois de reticências no fluxo", () => {
    const out: string[] = [];
    const f = makeSplitter((s) => out.push(s));
    f("Hum... ", false);
    expect(out).toEqual([]);
    f("Hum... Já sei!", true);
    expect(out).toEqual(["Hum...", "Já sei!"]);
  });

  it("marca no meio do texto, em pedaços de 12 caracteres, não aparece nas frases", () => {
    const t = "Um dinossauro verde que ruge! Vou anotar no meu livro. [[anotar_pedido: dinossauro verde que ruge]] E o que mais você me conta?";
    const parts = t.match(/[\s\S]{1,12}/g)!;
    expect(run(parts)).toEqual(["Um dinossauro verde que ruge!", "Vou anotar no meu livro.", "E o que mais você me conta?"]);
  });

  it("ignora 'frases' sem letras", () => {
    expect(run(["Oi! 🎅 ! Tudo bem?"])).toEqual(["Oi!", "Tudo bem?"]);
  });
});

describe("extractTools", () => {
  it("acha encerrar e pedidos (sem repetir)", () => {
    expect(extractTools("Tchau! [[encerrar_ligacao]]")).toEqual({ encerrar: true, pedidos: [] });
    expect(extractTools("Oba [[anotar_pedido: bola azul]] e [[ anotar_pedido : Bola Azul ]] [[anotar_pedido:boneca]]")).toEqual({
      encerrar: false,
      pedidos: ["bola azul", "boneca"],
    });
    expect(extractTools("Que legal!")).toEqual({ encerrar: false, pedidos: [] });
    expect(extractTools("<think>[[encerrar_ligacao]]</think>Oi")).toEqual({ encerrar: false, pedidos: [] });
  });
});
