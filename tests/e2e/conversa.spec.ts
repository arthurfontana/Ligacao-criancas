/**
 * SPEC §9, cenários 1, 2 e 3: atender e ouvir a saudação; a criança fala e o Papai Noel responde sem nenhum toque;
 * a criança interrompe e ele para de falar (barge-in).
 * O microfone falso repete uma fala de criança (~2,9 s) seguida de 6 s de silêncio; o provedor simulado transforma
 * a 1ª fala em "Oi Papai Noel!", a 2ª em "Eu quero um dinossauro verde que ruge." e a 4ª em "Tchau Papai Noel!".
 */
import { esperarEstado, estado, expect, falasDe, iniciarEAtender, prepararAreaDosPais, tela, test } from "./helpers";

test.describe("conversa por voz", () => {
  test("1. configurar, iniciar, tocar, atender e ouvir a saudação com o nome", async ({ page }) => {
    await prepararAreaDosPais(page);
    await page.getByTestId("legendas").check();
    // microfone no mudo: aqui só importa a saudação (a fala da criança é o cenário 2)
    await iniciarEAtender(page, { mudo: true });

    await expect(page.getByTestId("nome-personagem")).toHaveText("Papai Noel");
    await expect(page.getByTestId("local")).toHaveText("Polo Norte");
    await expect(page.getByTestId("timer")).toHaveText(/^\d\d:\d\d$/);

    // A saudação já estava pronta e começa a tocar logo depois do "blip" de atender, com o nome da criança.
    // (A resposta chega frase a frase: "Ho, ho, ho!" | "Olá, Lucas!" | "Que alegria falar com você." | "Como você está?")
    const s = await esperarEstado(page, (x) => x.mode === "falando" && x.caption === "Ho, ho, ho!", 5_000, "a 1ª frase da saudação toca");
    expect(falasDe(s, "assistant")[0]).toBe("Ho, ho, ho! Olá, Lucas! Que alegria falar com você. Como você está?");
    // A voz sai de verdade: o AnalyserNode da saída mede volume.
    await expect.poll(() => page.evaluate(() => window.__ligacao?.call?.outputLevel() ?? 0), { timeout: 3_000, intervals: [10] }).toBeGreaterThan(0.02);
    // A legenda troca quando cada frase começa a tocar e some quando ele termina.
    for (const frase of ["Olá, Lucas!", "Que alegria falar com você.", "Como você está?"]) {
      await expect(page.getByTestId("legenda")).toHaveText(frase, { timeout: 5_000 });
    }
    await esperarEstado(page, (x) => x.mode !== "falando" && x.caption === "", 5_000, "a saudação terminou");
    await expect(page.getByTestId("legenda")).toHaveCount(0);
    // O tempo corre no cronômetro.
    await expect(page.getByTestId("timer")).not.toHaveText("00:00", { timeout: 3_000 });

    await page.getByTestId("desligar").click();
    await expect(tela(page)).toHaveAttribute("data-tela", "fim");
  });

  test("2. a criança fala e o Papai Noel responde, sem nenhum toque, até se despedir", async ({ page }) => {
    test.setTimeout(120_000);
    await prepararAreaDosPais(page);
    await iniciarEAtender(page);

    // Daqui em diante, nenhum toque: só o microfone falso.
    let s = await esperarEstado(page, (x) => falasDe(x, "user").includes("Oi Papai Noel!"), 25_000, "o VAD ouviu a 1ª fala");
    s = await esperarEstado(page, (x) => falasDe(x, "assistant").some((t) => t.startsWith("Ho, ho, ho! Que bom ouvir a sua voz, Lucas!")), 10_000, "ele respondeu à 1ª fala");

    s = await esperarEstado(page, (x) => falasDe(x, "user").includes("Eu quero um dinossauro verde que ruge."), 25_000, "o VAD ouviu a 2ª fala");
    s = await esperarEstado(page, (x) => x.pedidos.includes("dinossauro verde que ruge"), 10_000, "anotar_pedido");
    expect(falasDe(s, "assistant").join(" ")).toContain("Um dinossauro verde que ruge! Vou anotar no meu livro.");
    // as marcas de ferramenta nunca chegam à fala
    expect(falasDe(s, "assistant").join(" ")).not.toContain("[[");

    // 4ª fala: "Tchau Papai Noel!" → encerrar_ligacao → tela de fim, sozinho.
    s = await esperarEstado(page, (x) => x.phase === "encerrada", 50_000, "a ligação termina com a despedida");
    expect(s.endReason).toBe("personagem");
    expect(falasDe(s, "user")).toContain("Tchau Papai Noel!");
    expect(falasDe(s, "assistant").join(" ")).toContain("Tchau, Lucas! Feliz Natal!");
    await expect(tela(page)).toHaveAttribute("data-tela", "fim");
    await expect(page.getByTestId("fim-pedidos")).toContainText("dinossauro verde que ruge");
    await expect(page.getByTestId("resumo")).toHaveText("Resumo simulado: dinossauro verde que ruge.");
  });

  test("3. a criança interrompe e o Papai Noel para de falar (barge-in)", async ({ page }) => {
    test.setTimeout(120_000);
    await prepararAreaDosPais(page);
    await iniciarEAtender(page);

    // A 1ª fala vira "Oi Papai Noel!" e a resposta é longa (3 frases, ~10 s); a próxima fala do microfone falso
    // chega ~9 s depois da anterior, no meio da resposta.
    await esperarEstado(page, (x) => falasDe(x, "assistant").some((t) => t.startsWith("Ho, ho, ho! Que bom ouvir")), 30_000, "resposta longa começou");
    await esperarEstado(page, (x) => x.mode === "falando", 5_000);

    const cortou = (t: { unheard?: boolean; text: string }) => !!t.unheard && /Que bom ouvir|Polo Norte|renas|Me conta/.test(t.text);
    const s = await esperarEstado(page, (x) => x.transcript.some(cortou), 25_000, "a resposta foi cortada pela fala da criança");
    const log = await page.evaluate(() => window.__ligacao?.call?.log() ?? []);
    expect(log.some((l) => l.includes("interrompido pela criança"))).toBe(true);
    // a parte não ouvida fica marcada (cinza) e a fala seguinte da criança é atendida
    const cortada = s.transcript.find(cortou)!;
    expect(cortada.role).toBe("assistant");

    // Logo depois da interrupção a saída fica em silêncio (o personagem parou de falar)…
    await expect.poll(async () => (await estado(page))?.mode, { timeout: 3_000 }).not.toBe("falando");
    await expect.poll(() => page.evaluate(() => window.__ligacao?.call?.outputLevel() ?? 1), { timeout: 2_000, intervals: [20] }).toBeLessThan(0.005);
    // …e ele responde à nova fala ("Eu quero um dinossauro…").
    await esperarEstado(page, (x) => x.pedidos.includes("dinossauro verde que ruge"), 20_000, "respondeu à fala que interrompeu");

    await page.getByTestId("desligar").click();
    await expect(tela(page)).toHaveAttribute("data-tela", "fim");
  });
});
