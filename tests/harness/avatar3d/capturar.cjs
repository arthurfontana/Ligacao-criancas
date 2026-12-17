// Captura rápida: node tests/harness/avatar3d/capturar.cjs <saida> <largura> <altura> <nome> [js]
const { chromium } = require("playwright");
const path = require("node:path");
(async () => {
  const [saida, w, h, nome, js] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const logs = [];
  page.on("console", (m) => logs.push(m.type() + ": " + m.text()));
  page.on("pageerror", (e) => logs.push("pageerror: " + e.message));
  await page.goto("http://localhost:5175/" + (process.env.ZIP ? "?zip=" + encodeURIComponent(process.env.ZIP) : ""));
  await page.waitForFunction(() => window.__harness3d.scene.layersReady() >= 1 || window.__harness3d.estado.falhas.length, null, { timeout: 60000 });
  console.log(await page.evaluate(() => ({ pronto: window.__harness3d.scene.layersReady(), ms: window.__harness3d.scene.rasterMs(), falhas: window.__harness3d.estado.falhas })));
  if (js) await page.evaluate(js);
  await page.waitForTimeout(4000);
  await page.screenshot({ path: path.join(saida, nome + ".png") });
  console.log(logs.join("\n"));
  await browser.close();
})();
