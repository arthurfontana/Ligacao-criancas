// Verificação da cena no navegador (Playwright headless). Uso, com o harness no ar na porta 5174:
//   node tests/harness/scene/verificar.cjs [pasta-das-capturas]
const { chromium } = require("playwright");
const path = require("node:path");
const fs = require("node:fs");

const URL = "http://localhost:5174/";
const saida = path.resolve(process.argv[2] || path.join(__dirname, "capturas"));
fs.mkdirSync(saida, { recursive: true });
const resultado = [];
const confere = (nome, ok, info) => {
  resultado.push({ nome, ok });
  console.log(`${ok ? "OK  " : "FALHA"} ${nome}${info !== undefined ? " -> " + JSON.stringify(info) : ""}`);
};

async function abrir(browser, w, h, query = "", opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, ...opts });
  const page = await ctx.newPage();
  const erros = [];
  page.on("console", (m) => (m.type() === "error" || m.type() === "warning") && erros.push(m.text()));
  page.on("pageerror", (e) => erros.push("pageerror: " + e.message));
  await page.goto(URL + query);
  return { ctx, page, erros };
}
const esperarCamadas = (page, n) =>
  page.waitForFunction((n) => window.__harness.scene.layersReady() >= n, n, { timeout: 20000 });

(async () => {
  const browser = await chromium.launch();

  // --- Papai Noel em retrato ---
  {
    const { ctx, page, erros } = await abrir(browser, 390, 844);
    await esperarCamadas(page, 13);
    const info = await page.evaluate(() => {
      const s = window.__harness.scene;
      return { pronto: s.layersReady(), total: s.layersTotal(), ms: s.rasterMs() };
    });
    confere("13/13 camadas", info.pronto === 13 && info.total === 13, info);
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(saida, "santa-retrato-fechada.png") });

    const fps = await page.evaluate(() => window.__harness.scene.measureFps(2500));
    confere("fps >= 50 em 2,5 s", fps.fps >= 50, fps);

    await page.evaluate(() => { window.__harness.estado.nivel = 0.08; window.__harness.scene.setMode("falando"); });
    await page.waitForTimeout(500);
    const aberta = await page.evaluate(() => window.__harness.scene.mouthOpen());
    confere("boca abre com sinal sintético", aberta > 0.6, aberta);
    await page.screenshot({ path: path.join(saida, "santa-retrato-falando.png") });
    await page.evaluate(() => { window.__harness.estado.nivel = 0; });
    await page.waitForTimeout(600);
    const fechada = await page.evaluate(() => window.__harness.scene.mouthOpen());
    confere("boca fecha no silêncio", fechada < 0.1, fechada);

    await page.evaluate(() => window.__harness.scene.setMode("pensando"));
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(saida, "santa-retrato-pensando.png") });
    await page.evaluate(() => window.__harness.scene.setMode("ouvindo"));
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(saida, "santa-retrato-ouvindo.png") });
    await page.evaluate(() => { window.__harness.scene.setMode("idle"); window.__harness.scene.wave(4000); });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(saida, "santa-retrato-aceno.png") });

    // voz simulada
    await page.evaluate(() => window.__harness.scene.setSimulatedTalk(true));
    let max = 0;
    for (let i = 0; i < 20; i++) { max = Math.max(max, await page.evaluate(() => window.__harness.scene.mouthOpen())); await page.waitForTimeout(60); }
    confere("voz simulada mexe a boca", max > 0.3, max);
    await page.evaluate(() => window.__harness.scene.setSimulatedTalk(false));

    // inativa: laço para e a cena some
    await page.evaluate(() => window.__harness.scene.setActive(false));
    const vis = await page.evaluate(() => getComputedStyle(document.querySelector(".pn-view")).visibility);
    confere("inativa esconde a cena", vis === "hidden", vis);
    const fpsInativa = await page.evaluate(() => window.__harness.scene.measureFps(800));
    confere("measureFps funciona com a cena inativa", fpsInativa.fps > 30, fpsInativa);
    await page.evaluate(() => window.__harness.scene.setActive(true));

    // várias instâncias e destroy limpam o DOM
    const limpo = await page.evaluate(() => {
      const h = window.__harness;
      const extra = document.createElement("div");
      extra.style.cssText = "position:fixed;left:0;top:0;width:100px;height:100px";
      document.body.appendChild(extra);
      const outra = h.criarSanta(extra);
      const antes = document.querySelectorAll(".pn-view").length;
      outra.destroy();
      const depois = document.querySelectorAll(".pn-view").length;
      h.scene.destroy();
      const zero = document.querySelectorAll(".pn-view").length;
      return { antes, depois, zero, filhos: extra.children.length };
    });
    confere("duas instâncias convivem e destroy limpa o DOM", limpo.antes === 2 && limpo.depois === 1 && limpo.zero === 0 && limpo.filhos === 0, limpo);
    confere("sem erros no console (retrato)", erros.length === 0, erros);
    await ctx.close();
  }

  // --- Papai Noel em paisagem ---
  {
    const { ctx, page, erros } = await abrir(browser, 1280, 720);
    await esperarCamadas(page, 13);
    await page.evaluate(() => { window.__harness.estado.nivel = 0.05; window.__harness.scene.setMode("falando"); });
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(saida, "santa-paisagem-falando.png") });
    await page.evaluate(() => { window.__harness.estado.nivel = 0; window.__harness.scene.setMode("idle"); });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(saida, "santa-paisagem-fechada.png") });
    await page.waitForTimeout(1500); // deixa a captura de tela assentar antes de medir
    const fps = await page.evaluate(() => window.__harness.scene.measureFps(2500));
    confere("fps >= 50 em paisagem", fps.fps >= 50, fps);
    // redimensionar refaz o desenho sem erros
    await page.setViewportSize({ width: 700, height: 900 });
    await page.waitForTimeout(1500);
    const apos = await page.evaluate(() => window.__harness.scene.layersReady());
    confere("redimensionar mantém 13 camadas", apos === 13, apos);
    confere("sem erros no console (paisagem)", erros.length === 0, erros);
    await ctx.close();
  }

  // --- movimento reduzido: câmera parada, boca e piscar continuam ---
  {
    const { ctx, page, erros } = await abrir(browser, 390, 844, "", { reducedMotion: "reduce" });
    await esperarCamadas(page, 13);
    const mundo = () => page.evaluate(() => document.querySelector(".pn-world").style.transform);
    const a = await mundo();
    await page.waitForTimeout(700);
    const b = await mundo();
    confere("movimento reduzido: câmera parada", a === b && !!a, { a, b });
    const anim = await page.evaluate(() => getComputedStyle(document.querySelector(".pn-bk")).animationName);
    confere("movimento reduzido: luzes sem animação", anim === "none", anim);
    await page.evaluate(() => { window.__harness.estado.nivel = 0.08; });
    await page.waitForTimeout(400);
    const o = await page.evaluate(() => window.__harness.scene.mouthOpen());
    confere("movimento reduzido: boca continua", o > 0.6, o);
    confere("sem erros no console (reduzido)", erros.length === 0, erros);
    await ctx.close();
  }

  // --- foto ---
  {
    const { ctx, page, erros } = await abrir(browser, 390, 844, "?foto=" + encodeURIComponent("/foto-exemplo.svg"));
    await esperarCamadas(page, 1);
    const tot = await page.evaluate(() => window.__harness.scene.layersTotal());
    confere("foto: 1 camada", tot === 1, tot);
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(saida, "foto-retrato-parada.png") });
    await page.evaluate(() => { window.__harness.estado.nivel = 0.07; window.__harness.scene.setMode("falando"); });
    await page.waitForTimeout(500);
    const o = await page.evaluate(() => window.__harness.scene.mouthOpen());
    confere("foto: abertura segue o volume", o > 0.6, o);
    await page.screenshot({ path: path.join(saida, "foto-retrato-falando.png") });
    const fps = await page.evaluate(() => window.__harness.scene.measureFps(2000));
    confere("foto: fps >= 50", fps.fps >= 50, fps);
    await page.evaluate(() => { window.__harness.estado.nivel = 0; });
    await page.waitForTimeout(600);
    const f = await page.evaluate(() => window.__harness.scene.mouthOpen());
    confere("foto: fecha no silêncio", f < 0.1, f);
    confere("sem erros no console (foto)", erros.length === 0, erros);
    await ctx.close();
  }
  {
    const { ctx, page } = await abrir(browser, 1280, 720, "?foto=" + encodeURIComponent("/foto-exemplo.svg"));
    await esperarCamadas(page, 1);
    await page.evaluate(() => { window.__harness.estado.nivel = 0.06; });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(saida, "foto-paisagem-falando.png") });
    await ctx.close();
  }

  await browser.close();
  const falhas = resultado.filter((r) => !r.ok);
  console.log(`\n${resultado.length - falhas.length}/${resultado.length} verificações passaram`);
  process.exit(falhas.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
