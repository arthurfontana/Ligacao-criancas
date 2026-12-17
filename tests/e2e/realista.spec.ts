/**
 * Papai Noel realista: o segundo personagem da lista, com rosto por IA (simulado), foto viva (WebGL)
 * e o personagem com foto que não anima. Tudo com o provedor simulado (LIVE_MOCK=1).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { esperarEstado, expect, iniciarEAtender, prepararAreaDosPais, tela, test } from "./helpers";

const ROSTO_JSON = readFileSync(path.resolve(__dirname, "../unit/fixtures/rosto-canonico.json"), "utf8");
const REAL = '[data-testid="personagem"][data-id="papai-noel-realista"]';
const DESENHADO = '[data-testid="personagem"][data-id="papai-noel"]';

// O WebGL por software (SwiftShader) é lento e pode faltar no headless: os args valem só para estes testes.
test.use({ launchOptions: { args: [
  "--use-fake-ui-for-media-stream",
  "--use-fake-device-for-media-stream",
  `--use-file-for-fake-audio-capture=${path.resolve(__dirname, "fixtures/fala-crianca.wav")}`,
  "--autoplay-policy=no-user-gesture-required",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--ignore-gpu-blocklist",
] } });

const boca = (page: Page) => page.evaluate(() => window.__ligacao?.scene?.mouthOpen() ?? -1);

/** Gera um PNG 600×800 (gradiente cor de pele, sem pessoa real) no próprio navegador. */
async function pngSintetico(page: Page, w = 600, h = 800): Promise<string> {
  return page.evaluate(
    ([w, h]) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const g = c.getContext("2d")!;
      const gr = g.createLinearGradient(0, 0, w, h);
      gr.addColorStop(0, "#e8b896");
      gr.addColorStop(1, "#b9805e");
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
      return c.toDataURL("image/png").split(",")[1];
    },
    [w, h],
  );
}

/** Guarda foto e rosto do Papai Noel realista no IndexedDB (a página já deve estar aberta). */
async function semearFotoERosto(page: Page) {
  const png = await pngSintetico(page);
  await page.evaluate(
    async ([b64, rostoJson]) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const db = await new Promise<IDBDatabase>((ok, erro) => {
        const req = indexedDB.open("ligacao-criancas", 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains("fotos")) req.result.createObjectStore("fotos");
        };
        req.onsuccess = () => ok(req.result);
        req.onerror = () => erro(req.error);
      });
      await new Promise<void>((ok, erro) => {
        const tx = db.transaction("fotos", "readwrite");
        const loja = tx.objectStore("fotos");
        loja.put(new Blob([bytes], { type: "image/png" }), "papai-noel-realista");
        loja.put(new Blob([rostoJson], { type: "application/json" }), "papai-noel-realista#rosto");
        tx.oncomplete = () => ok();
        tx.onerror = () => erro(tx.error);
      });
      db.close();
    },
    [png, ROSTO_JSON],
  );
}

test("R1. a lista mostra os dois Papais Noéis e o realista sem foto não liga", async ({ page }) => {
  await prepararAreaDosPais(page);
  await expect(page.locator(DESENHADO)).toBeVisible();
  await expect(page.locator(REAL)).toBeVisible();
  await expect(page.locator(REAL)).toContainText("Papai Noel realista");
  // o desenhado continua sendo o padrão
  await expect(page.locator(DESENHADO)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("rosto-realista")).toHaveCount(0);

  await page.locator(REAL).click();
  await expect(page.locator(REAL)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("rosto-realista")).toBeVisible();
  await expect(page.getByTestId("criar-rosto-ia")).toBeVisible();
  await expect(page.getByTestId("escolher-rosto")).toBeAttached();

  await page.getByTestId("iniciar").click();
  await expect(page.getByTestId("erro")).toHaveText("Crie ou escolha o rosto do Papai Noel realista primeiro.");
  await expect(tela(page)).toHaveAttribute("data-tela", "setup");
});

test("R2. criar o rosto com IA (simulador): a foto aparece, o rosto é achado e a ligação acontece com a foto viva", async ({ page }) => {
  await prepararAreaDosPais(page);
  await page.locator(REAL).click();
  await page.getByTestId("criar-rosto-ia").click();
  await expect(page.getByTestId("rosto-progresso")).toBeVisible();

  const prev = page.getByTestId("rosto-realista").locator('img[alt="Rosto do Papai Noel realista"]');
  await expect(prev).toBeVisible({ timeout: 30_000 });
  await expect(prev).toHaveAttribute("src", /^blob:/);
  await expect(page.getByTestId("rosto-progresso")).toHaveCount(0);
  // o retrato simulado (SVG com um rosto desenhado) já basta para o MediaPipe achar o rosto
  await expect(page.getByTestId("rosto-status")).toContainText("Pronto: ele mexe a boca", { timeout: 30_000 });
  await expect(page.getByTestId("rosto-erro")).toHaveCount(0);

  await iniciarEAtender(page, { mudo: true });
  await expect(page.locator("[data-cena]")).toHaveAttribute("data-cena", "vivo");
  await expect(page.locator("[data-cena]")).toHaveAttribute("data-vivo", "1", { timeout: 45_000 });
  await page.getByTestId("desligar").click();
  await expect(tela(page)).toHaveAttribute("data-tela", "fim");
});

test("R3. foto viva semeada: a cena vira viva com WebGL e a boca segue a voz", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto("/");
  await semearFotoERosto(page);
  await prepararAreaDosPais(page);
  await page.locator(REAL).click();
  await expect(page.getByTestId("rosto-status")).toContainText("Pronto: ele mexe a boca");

  await iniciarEAtender(page, { mudo: true });
  const cena = page.locator("[data-cena]");
  await expect(cena).toHaveAttribute("data-cena", "vivo");
  await expect(cena).toHaveAttribute("data-vivo", "1", { timeout: 45_000 });
  await expect(cena.locator("canvas.pn-vivo-canvas")).toBeAttached();
  await expect.poll(() => page.evaluate(() => window.__ligacao?.scene?.layersReady()), { timeout: 5_000 }).toBe(2);

  // a boca abre enquanto o Papai Noel fala (a saudação), se ainda estiver falando
  await esperarEstado(page, (s) => s.mode === "falando" || s.transcript.some((t) => t.role === "assistant"), 20_000);
  await expect.poll(() => boca(page), { timeout: 20_000, intervals: [30], message: "boca abre com a voz" }).toBeGreaterThan(0.1);

  await page.getByTestId("desligar").click();
  await expect(tela(page)).toHaveAttribute("data-tela", "fim");
});

test("R4. personagem com foto e animar desligado fica com a foto parada", async ({ page }) => {
  await prepararAreaDosPais(page);
  const png = await pngSintetico(page, 800, 1200);

  await page.getByTestId("novo-personagem").click();
  await expect(tela(page)).toHaveAttribute("data-tela", "personagem");
  await page.getByTestId("p-foto").setInputFiles({ name: "tio.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await page.getByTestId("p-nome").fill("Tio Beto");
  await page.getByTestId("p-descricao").fill("O tio do Lucas, brincalhão, adora contar piadas e pescar.");
  await page.getByTestId("p-local").fill("Casa do tio");
  const animar = page.getByTestId("animar");
  await expect(animar).toBeChecked();
  await animar.uncheck();
  await page.getByTestId("p-salvar").click();
  await expect(tela(page)).toHaveAttribute("data-tela", "setup");
  await expect(page.locator('[data-testid="personagem"][aria-pressed="true"]')).toContainText("Tio Beto");

  await iniciarEAtender(page, { mudo: true });
  await expect(page.locator("[data-cena]")).toHaveAttribute("data-cena", "foto");
  await expect(page.locator(".pn-photo img")).toHaveAttribute("src", /^blob:/);
  await page.waitForTimeout(1_500);
  await expect(page.locator("[data-cena][data-vivo]")).toHaveCount(0);
  await expect(page.locator("canvas.pn-vivo-canvas")).toHaveCount(0);
  await page.getByTestId("desligar").click();
  await expect(tela(page)).toHaveAttribute("data-tela", "fim");
});
