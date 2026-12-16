import { describe, expect, it } from "vitest";
import { buildInstructions, openingMessages, toChatMessages } from "@/lib/server/prompts";
import { FALAS_CRIANCA, createMockProvider, mockReplyText, mockSpeechPcm, rmsPcm16 } from "@/lib/server/mock-provider";
import type { ConversaCfg, Fala } from "@/lib/types";

const cfg: ConversaCfg = { crianca: { nome: "Lucas", idade: "5" }, missao: "", personagem: { tipo: "papai-noel" } };
const msgs = (falas: Fala[], notas?: string[]) => toChatMessages(buildInstructions(cfg, { notas }), falas, "Lucas");
const collect = async <T,>(it: AsyncIterable<T>) => {
  const out: T[] = [];
  for await (const x of it) out.push(x);
  return out;
};

describe("provedor simulado", () => {
  it("respostas do §4.5", () => {
    expect(mockReplyText(openingMessages(cfg))).toBe("Ho, ho, ho! Olá, Lucas! Que alegria falar com você. Como você está?");
    expect(mockReplyText(msgs([{ role: "user", content: "Oi Papai Noel!" }]))).toContain("Que bom ouvir a sua voz, Lucas!");
    expect(mockReplyText(msgs([{ role: "user", content: "Eu quero um dinossauro verde que ruge." }]))).toContain("[[anotar_pedido: dinossauro verde que ruge]]");
    expect(mockReplyText(msgs([{ role: "user", content: "Tchau Papai Noel!" }]))).toBe("Tchau, Lucas! Feliz Natal! [[encerrar_ligacao]]");
    expect(mockReplyText(msgs([{ role: "user", content: "Eu comi toda a salada hoje." }]))).toBe("Ho, ho, ho! Que legal! E o que mais?");
    expect(mockReplyText(msgs([{ role: "pais", content: "Pergunte da escola" }]))).toBe("Ho, ho, ho! Os duendes me contaram uma coisa: Pergunte da escola.");
    expect(mockReplyText(msgs([{ role: "pais", content: "Despeça-se agora" }]))).toContain("[[encerrar_ligacao]]");
    const aviso = toChatMessages(buildInstructions(cfg, { elapsedMs: 590_000, maxMs: 600_000 }), [{ role: "user", content: "oi" }], "Lucas");
    expect(mockReplyText(aviso)).toBe("Ho, ho, ho! Foi muito bom falar com você, Lucas. Feliz Natal! [[encerrar_ligacao]]");
    expect(mockReplyText(msgs([{ role: "user", content: "legal" }], ["a", "Fale do Rex"]))).toBe("Ho, ho, ho! Que legal! E o que mais? Lembrei: Fale do Rex.");
  });

  it("transcrição: silêncio vazio; fala segue o número de falas da criança", async () => {
    const p = createMockProvider("");
    expect(await p.transcribe(Buffer.alloc(3200))).toBe("");
    const voz = mockSpeechPcm("uma frase qualquer");
    expect(rmsPcm16(voz)).toBeGreaterThan(0.05);
    expect(await p.transcribe(voz, { userTurns: 5 })).toBe(FALAS_CRIANCA[1]);
  });

  it("voz: 22 050 Hz, 60 ms por caractere entre 0,5 s e 7 s, em pedaços de 100 ms", async () => {
    const p = createMockProvider("");
    const pedacos = await collect(p.synthesize("x".repeat(20), "PT-BR.Diego"));
    const bytes = pedacos.reduce((n, b) => n + b.length, 0);
    expect(bytes / 2 / 22050).toBeCloseTo(1.2, 2);
    expect(pedacos[0].length).toBe(4410);
    expect(mockSpeechPcm("a").length / 2 / 22050).toBeCloseTo(0.5, 2);
    expect(mockSpeechPcm("a".repeat(500)).length / 2 / 22050).toBeCloseTo(7, 2);
  });

  it("texto em pedaços de 12 caracteres", async () => {
    const p = createMockProvider("");
    const partes = await collect(p.reply(openingMessages(cfg)));
    expect(partes[0]).toHaveLength(12);
    expect(partes.join("")).toBe(mockReplyText(openingMessages(cfg)));
  });
});
