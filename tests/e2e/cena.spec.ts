/**
 * SPEC §9, cenário 9: desenho com 13 camadas prontas, ~60 fps no navegador sem GPU do CI,
 * boca que abre com o áudio e fecha no silêncio. E o personagem com foto estática de fundo.
 */
import type { Page } from "@playwright/test";
import { esperarEstado, expect, falasDe, iniciarEAtender, prepararAreaDosPais, tela, test } from "./helpers";

const CI = !!process.env.CI;
const boca = (page: Page) => page.evaluate(() => window.__ligacao?.scene?.mouthOpen() ?? -1);

test("9. desenho: 13 camadas, fluidez e boca que segue a voz", async ({ page }) => {
  await prepararAreaDosPais(page);
  // microfone no mudo: a saudação toca inteira e depois fica silêncio de verdade
  await iniciarEAtender(page, { mudo: true });

  const camadas = await page.evaluate(() => ({ prontas: window.__ligacao?.scene?.layersReady(), total: window.__ligacao?.scene?.layersTotal() }));
  expect(camadas).toEqual({ prontas: 13, total: 13 });

  // Boca abre enquanto o Papai Noel fala (a saudação está tocando)…
  await esperarEstado(page, (s) => s.mode === "falando", 5_000);
  await expect.poll(() => boca(page), { timeout: 4_000, intervals: [16], message: "boca abre com a voz" }).toBeGreaterThan(0.2);
  // …e fecha no silêncio, quando a saudação termina.
  await esperarEstado(page, (s) => s.mode !== "falando" && s.caption === "", 15_000, "a saudação terminou");
  await expect.poll(() => page.evaluate(() => window.__ligacao?.call?.outputLevel() ?? 1), { timeout: 2_000 }).toBeLessThan(0.005);
  await expect.poll(() => boca(page), { timeout: 2_000, intervals: [50], message: "boca fecha no silêncio" }).toBeLessThan(0.1);
  await page.waitForTimeout(500);
  expect(await boca(page), "continua fechada (sem tremer)").toBeLessThan(0.1);

  // Fluidez: 60 fps esperados; ≥ 50 no computador, ≥ 45 no CI (máquina compartilhada, sem GPU).
  const fps = await page.evaluate(() => window.__ligacao!.scene!.measureFps(2500));
  console.log(`fluidez: ${fps.fps.toFixed(1)} fps, p95 ${fps.p95.toFixed(1)} ms, desenho ${fps.drawMs.toFixed(2)} ms/quadro`);
  if (CI && fps.fps < 50) console.warn(`AVISO: fluidez abaixo de 50 fps no CI (${fps.fps.toFixed(1)})`);
  expect(fps.fps).toBeGreaterThanOrEqual(CI ? 45 : 50);

  await page.getByTestId("desligar").click();
  await expect(tela(page)).toHaveAttribute("data-tela", "fim");
});

test("9b. personagem com foto: a foto fica de fundo e a ligação funciona igual", async ({ page }) => {
  await prepararAreaDosPais(page);

  // Uma foto PNG feita na hora (gradiente) para o editor reduzir e guardar no aparelho.
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 800;
    c.height = 1200;
    const g = c.getContext("2d")!;
    const gr = g.createLinearGradient(0, 0, 800, 1200);
    gr.addColorStop(0, "#c0392b");
    gr.addColorStop(1, "#f1c40f");
    g.fillStyle = gr;
    g.fillRect(0, 0, 800, 1200);
    return c.toDataURL("image/png").split(",")[1];
  });

  await page.getByTestId("novo-personagem").click();
  await expect(tela(page)).toHaveAttribute("data-tela", "personagem");
  await page.getByTestId("p-foto").setInputFiles({ name: "vovo.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await page.getByTestId("p-nome").fill("Vovó Lúcia");
  await page.getByTestId("p-descricao").fill("A avó do Lucas, muito carinhosa, adora fazer bolo de cenoura.");
  await page.getByTestId("p-local").fill("Casa da vovó");
  await page.getByTestId("p-salvar").click();
  await expect(tela(page)).toHaveAttribute("data-tela", "setup");
  const cartao = page.locator('[data-testid="personagem"][aria-pressed="true"]');
  await expect(cartao).toContainText("Vovó Lúcia");
  await expect(cartao.locator("img")).toBeVisible();

  await iniciarEAtender(page);
  await expect(page.getByTestId("nome-personagem")).toHaveText("Vovó Lúcia");
  await expect(page.getByTestId("local")).toHaveText("Casa da vovó");
  await expect
    .poll(() => page.evaluate(() => ({ prontas: window.__ligacao?.scene?.layersReady(), total: window.__ligacao?.scene?.layersTotal() })))
    .toEqual({ prontas: 1, total: 1 });
  // é a foto guardada no aparelho (blob:), não o fundo de reserva nem o desenho do Papai Noel
  await expect(page.locator(".pn-photo img")).toHaveAttribute("src", /^blob:/);
  await expect(page.locator(".pn-photo img")).toHaveJSProperty("naturalWidth", 800);
  // a saudação chega aos pedaços (com a foto viva procurando o rosto ao mesmo tempo): espera ela ter o nome
  await esperarEstado(page, (x) => x.mode === "falando" && (falasDe(x, "assistant")[0] ?? "").includes("Lucas"), 8_000);
  await expect.poll(() => boca(page), { timeout: 4_000, intervals: [16] }).toBeGreaterThan(0.2);

  await page.getByTestId("desligar").click();
  await expect(tela(page)).toHaveAttribute("data-tela", "fim");
  await page.getByTestId("area-dos-pais").click();
  // A foto fica só no aparelho: depois de recarregar, o personagem continua lá com a miniatura.
  await page.reload();
  await expect(page.locator('[data-testid="personagem"][aria-pressed="true"]')).toContainText("Vovó Lúcia");
  await expect(page.locator('[data-testid="personagem"][aria-pressed="true"] img')).toBeVisible();
});
