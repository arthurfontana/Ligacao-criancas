/**
 * SPEC §9, cenários 1, 2 e 3: atender e ouvir a saudação; a criança fala e o Papai Noel responde sem nenhum toque;
 * a criança interrompe e ele para de falar (barge-in).
 * O servidor roda com LIVE_MOCK=1: no lugar da OpenAI, o navegador usa o simulador (src/lib/call/mock-link.ts), que
 * imita os eventos da Realtime API e gera uma voz sintética. O microfone falso repete uma fala de criança (~2,9 s)
 * seguida de 6 s de silêncio; o simulador transforma a 1ª fala em "Oi Papai Noel!", a 2ª em
 * "Eu quero um dinossauro verde que ruge." e a 4ª em "Tchau Papai Noel!".
 */
import { abrirAjustes, esperarEstado, estado, expect, falasDe, iniciar, iniciarEAtender, prepararAreaDosPais, tela, test } from "./helpers";

test.describe("conversa por voz", () => {
  test("1. configurar, iniciar, tocar, atender e ouvir a saudação com o nome", async ({ page }) => {
    await prepararAreaDosPais(page);
    await abrirAjustes(page);
    await page.getByTestId("legendas").check();
    // microfone no mudo: aqui só importa a saudação (a fala da criança é o cenário 2)
    await iniciarEAtender(page, { mudo: true });

    await expect(page.getByTestId("nome-personagem")).toHaveText("Papai Noel");
    await expect(page.getByTestId("local")).toHaveText("Polo Norte");
    await expect(page.getByTestId("timer")).toHaveText(/^\d\d:\d\d$/);

    // Logo depois do "blip" de atender o personagem cumprimenta, com o nome da criança.
    await esperarEstado(page, (x) => x.mode === "falando", 5_000, "a saudação toca");
    // A voz sai de verdade: o AnalyserNode da saída mede volume.
    await expect.poll(() => page.evaluate(() => window.__ligacao?.call?.outputLevel() ?? 0), { timeout: 3_000, intervals: [10] }).toBeGreaterThan(0.02);
    // A legenda acompanha o que ele já disse e some quando ele termina.
    await expect(page.getByTestId("legenda")).toContainText("Olá, Lucas!", { timeout: 5_000 });
    const s = await esperarEstado(page, (x) => x.mode !== "falando" && x.caption === "", 8_000, "a saudação terminou");
    expect(falasDe(s, "assistant")[0]).toBe("Ho, ho, ho! Olá, Lucas! Tudo bem com você?");
    // O som sai pelo Web Audio (alto-falante do celular), não pelo <audio>, que fica mudo: no celular, a faixa
    // do WebRTC tocada direto num <audio> vai para o alto-falante de ouvido, como numa ligação telefônica.
    expect((await page.evaluate(() => window.__ligacao?.call?.log() ?? [])).some((l) => l.includes("som pelo alto-falante"))).toBe(true);
    await expect(page.getByTestId("legenda")).toHaveCount(0);
    // O tempo corre no cronômetro.
    await expect(page.getByTestId("timer")).not.toHaveText("00:00", { timeout: 3_000 });

    await page.getByTestId("desligar").click();
    await expect(tela(page)).toHaveAttribute("data-tela", "fim");
  });

  test("1c. atender abre um AudioContext novo, já com o microfone aberto, e a voz é medida nele", async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __ctxs: AudioContext[] };
      w.__ctxs = [];
      const Orig = window.AudioContext;
      window.AudioContext = class extends Orig {
        constructor(o?: AudioContextOptions) {
          super(o);
          w.__ctxs.push(this);
        }
      };
    });
    await prepararAreaDosPais(page);
    await iniciar(page);
    const contextos = () => page.evaluate(() => (window as unknown as { __ctxs: AudioContext[] }).__ctxs.length);
    const antes = await contextos();
    await page.getByTestId("atender").click();
    await expect.poll(contextos).toBe(antes + 1);
    await expect.poll(() => page.evaluate(() => window.__ligacao?.call?.outputLevel() ?? 0), { timeout: 10_000, intervals: [50] }).toBeGreaterThan(0.01);
  });

  test("1d. botão do alto-falante troca a saída do som e volta", async ({ page }) => {
    await prepararAreaDosPais(page);
    await iniciarEAtender(page, { mudo: true });
    const registro = () => page.evaluate(() => (window.__ligacao?.call?.log() ?? []).join("\n"));
    await page.getByTestId("trocar-som").click();
    await expect.poll(registro).toMatch(/som pelo elemento de áudio/);
    await page.getByTestId("trocar-som").click();
    await expect.poll(registro).toMatch(/som pelo elemento de áudio[\s\S]*som pelo alto-falante/);
  });

  test("1b. aparelho em que o Web Audio não recebe a voz: o som troca sozinho para o elemento de áudio", async ({ page }) => {
    // Simula um navegador em que a faixa remota chega muda ao Web Audio (todo MediaStreamSource vira silêncio).
    await page.addInitScript(() => {
      AudioContext.prototype.createMediaStreamSource = function (this: AudioContext) {
        const mudo = this.createConstantSource();
        mudo.offset.value = 0;
        mudo.start();
        return mudo as unknown as MediaStreamAudioSourceNode;
      };
    });
    await prepararAreaDosPais(page);
    await iniciarEAtender(page, { mudo: true });
    await expect
      .poll(async () => (await page.evaluate(() => window.__ligacao?.call?.log() ?? [])).some((l) => l.includes("som pelo elemento de áudio")), { timeout: 10_000 })
      .toBe(true);
    // sem volume medível, a boca do desenho é simulada enquanto ele fala
    await page.getByTestId("desligar").click();
    await expect(tela(page)).toHaveAttribute("data-tela", "fim");
  });

  test("2. a criança fala e o Papai Noel responde, sem nenhum toque, até se despedir", async ({ page }) => {
    test.setTimeout(120_000);
    await prepararAreaDosPais(page);
    await iniciarEAtender(page);

    // Daqui em diante, nenhum toque: só o microfone falso.
    let s = await esperarEstado(page, (x) => falasDe(x, "user").includes("Oi Papai Noel!"), 25_000, "a OpenAI (simulada) ouviu a 1ª fala");
    s = await esperarEstado(page, (x) => falasDe(x, "assistant").some((t) => t.startsWith("Ho, ho, ho! Que bom ouvir a sua voz, Lucas!")), 10_000, "ele respondeu à 1ª fala");

    s = await esperarEstado(page, (x) => falasDe(x, "user").includes("Eu quero um dinossauro verde que ruge."), 25_000, "ouviu a 2ª fala");
    s = await esperarEstado(page, (x) => x.pedidos.includes("dinossauro verde que ruge"), 10_000, "anotar_pedido");
    expect(falasDe(s, "assistant").join(" ")).toContain("Um dinossauro verde que ruge! Vou anotar no meu livro.");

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
    // interromper só existe com o viva-voz desligado (no viva-voz o microfone espera ele terminar)
    await abrirAjustes(page);
    await page.getByTestId("viva-voz").uncheck();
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
