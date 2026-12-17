// Verificação do avatar 3D no Chromium headless (Playwright), sem GPU (swiftshader: ~2 fps, é normal).
// Com o harness no ar (veja vite.config.mts):
//   node tests/harness/avatar3d/verificar.cjs [pasta-das-capturas] [--lento]
// --lento inclui o teste do limite de 30 s de carga.
const { chromium } = require("playwright");
const path = require("node:path");
const fs = require("node:fs");

const URL = "http://localhost:5175/";
const saida = path.resolve(process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : path.join(__dirname, "capturas"));
const lento = process.argv.includes("--lento");
fs.mkdirSync(saida, { recursive: true });
let falhou = 0;
const confere = (nome, ok, info) => {
  if (!ok) falhou++;
  console.log(`${ok ? "OK   " : "FALHA"} ${nome}${info !== undefined ? " -> " + JSON.stringify(info) : ""}`);
};
const ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];

async function abrir(browser, w, h, query = "", opts = {}, init) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, ...opts });
  const page = await ctx.newPage();
  const erros = [];
  page.on("console", (m) => m.type() === "error" && erros.push(m.text()));
  page.on("pageerror", (e) => erros.push("pageerror: " + e.message));
  if (init) await page.addInitScript(init);
  await page.goto(URL + query);
  await page.waitForFunction(() => window.__harness3d, null, { timeout: 20000 });
  return { ctx, page, erros };
}
const pronto = (page, t = 60000) =>
  page.waitForFunction(() => window.__harness3d.scene.layersReady() >= 1 || window.__harness3d.estado.falhas.length > 0, null, { timeout: t });
const foto = (page, nome) => page.screenshot({ path: path.join(saida, nome + ".png") });

(async () => {
  const browser = await chromium.launch({ args: ARGS });

  // --- retrato: carga, boca fechada/aberta, modos, aceno ---
  {
    const { ctx, page, erros } = await abrir(browser, 390, 844);
    await pronto(page);
    const info = await page.evaluate(() => {
      const s = window.__harness3d.scene;
      return { pronto: s.layersReady(), total: s.layersTotal(), ms: s.rasterMs(), falhas: window.__harness3d.estado.falhas, canvas: document.querySelectorAll("canvas").length };
    });
    confere("carregou (1/1), sem falha, um canvas", info.pronto === 1 && info.total === 1 && info.falhas.length === 0 && info.canvas === 1, info);
    confere("rasterMs > 0", info.ms > 0, info.ms);
    await page.waitForTimeout(2500);
    await foto(page, "01-retrato-boca-fechada");
    const repouso = await page.evaluate(() => window.__harness3d.scene.mouthOpen());
    confere("boca em repouso ~0,04", repouso < 0.08, repouso);

    await page.evaluate(() => { window.__harness3d.estado.nivel = 0.1; window.__harness3d.scene.setMode("falando"); });
    await page.waitForTimeout(3000);
    const aberta = await page.evaluate(() => window.__harness3d.scene.mouthOpen());
    confere("boca abre com sinal sintético", aberta > 0.6, aberta);
    await foto(page, "02-retrato-boca-aberta");

    await page.evaluate(() => { window.__harness3d.estado.nivel = 0.03; });
    await page.waitForTimeout(2500);
    await foto(page, "03-retrato-boca-meia");

    await page.evaluate(() => { window.__harness3d.estado.nivel = 0; window.__harness3d.scene.setMode("pensando"); });
    await page.waitForTimeout(4000);
    await foto(page, "04-retrato-pensando");

    await page.evaluate(() => window.__harness3d.scene.setMode("ouvindo"));
    await page.waitForTimeout(4000);
    await foto(page, "05-retrato-ouvindo");

    await page.evaluate(() => { window.__harness3d.scene.setMode("idle"); window.__harness3d.scene.wave(6000); });
    await page.waitForTimeout(3200);
    await foto(page, "06-retrato-aceno");

    await page.evaluate(() => { window.__harness3d.scene.setMode("falando"); window.__harness3d.scene.setLevelSource(null); window.__harness3d.scene.setSimulatedTalk(true); });
    await page.waitForTimeout(1500);
    const sim = await page.evaluate(async () => {
      const v = [];
      for (let i = 0; i < 30; i++) { v.push(window.__harness3d.scene.mouthOpen()); await new Promise((r) => setTimeout(r, 60)); }
      return { min: Math.min(...v), max: Math.max(...v) };
    });
    confere("fala simulada mexe a boca", sim.max - sim.min > 0.15, sim);
    await page.evaluate(() => window.__harness3d.scene.setSimulatedTalk(false));

    const fps = await page.evaluate(() => window.__harness3d.scene.measureFps(3000));
    confere("measureFps devolve números (sem GPU: ~2 fps)", fps.fps > 0 && Number.isFinite(fps.p95), fps);

    // setActive(false): escondido e sem quadros novos
    await page.evaluate(() => window.__harness3d.scene.setActive(false));
    await page.waitForTimeout(300);
    const oculto = await page.evaluate(() => getComputedStyle(document.querySelector(".pn-avatar3d")).visibility);
    const rafs = await page.evaluate(async () => {
      let n = 0;
      const orig = window.requestAnimationFrame;
      window.requestAnimationFrame = (cb) => { n++; return orig(cb); };
      await new Promise((r) => setTimeout(r, 2500));
      window.requestAnimationFrame = orig;
      return n;
    });
    confere("setActive(false) esconde a cena", oculto === "hidden", oculto);
    confere("setActive(false) para todos os laços (0 requestAnimationFrame)", rafs === 0, rafs);
    await page.evaluate(() => window.__harness3d.scene.setActive(true));
    await page.waitForTimeout(3000);
    const visivel = await page.evaluate(() => getComputedStyle(document.querySelector(".pn-avatar3d")).visibility);
    const fps2 = await page.evaluate(() => window.__harness3d.scene.measureFps(7000));
    confere("setActive(true) volta a desenhar", visivel === "visible" && fps2.fps > 0, { visivel, fps2 });
    await foto(page, "07-retrato-reativado");

    confere("sem console.error/pageerror no retrato", erros.length === 0, erros.slice(0, 3));
    await ctx.close();
  }

  // --- paisagem ---
  {
    const { ctx, page, erros } = await abrir(browser, 1280, 720);
    await pronto(page);
    await page.evaluate(() => { window.__harness3d.estado.nivel = 0.05; window.__harness3d.scene.setMode("falando"); });
    await page.waitForTimeout(3500);
    await foto(page, "08-paisagem-falando");
    confere("sem erros na paisagem", erros.length === 0, erros.slice(0, 3));
    // redimensionar reaplica o enquadramento
    await page.setViewportSize({ width: 600, height: 900 });
    await page.waitForTimeout(3500);
    await foto(page, "09-redimensionado-retrato");
    await ctx.close();
  }

  // --- densidade 3x: o canvas é limitado a 2x ---
  {
    const { ctx, page } = await abrir(browser, 390, 844, "", { deviceScaleFactor: 3 });
    await pronto(page);
    const dim = await page.evaluate(() => { const c = document.querySelector("canvas"); return { w: c.width, h: c.height }; });
    confere("DPR 3 limitado a 2 (canvas 780x1688)", dim.w === 780 && dim.h === 1688, dim);
    await ctx.close();
  }

  // --- criar -> destruir -> criar (mesmo zip e outro zip), sem vazar canvas nem erros ---
  {
    const { ctx, page, erros } = await abrir(browser, 390, 844);
    await pronto(page);
    const r = await page.evaluate(async () => {
      const h = window.__harness3d;
      const espera = (s) => new Promise((ok) => {
        const t0 = performance.now();
        const i = setInterval(() => { if (s.layersReady() >= 1 || h.estado.falhas.length || performance.now() - t0 > 60000) { clearInterval(i); ok(); } }, 100);
      });
      const out = [];
      h.scene.destroy();
      out.push({ apos_destroy_canvas: document.querySelectorAll("canvas").length, hosts: document.querySelectorAll(".pn-avatar3d").length });
      let s2 = h.criar("/amostra/avatar.zip");
      await espera(s2);
      out.push({ s2: s2.layersReady(), canvas: document.querySelectorAll("canvas").length });
      s2.destroy(); s2.destroy(); // idempotente
      const s3 = h.criar("/amostra/avatar.zip");
      s3.destroy(); // destruído antes de carregar
      const s4 = h.criar("/amostra/avatar.zip");
      await espera(s4);
      out.push({ s4: s4.layersReady(), canvas: document.querySelectorAll("canvas").length, hosts: document.querySelectorAll(".pn-avatar3d").length, falhas: h.estado.falhas });
      window.__s4 = s4;
      return out;
    });
    confere("destroy remove tudo", r[0].apos_destroy_canvas === 0 && r[0].hosts === 0, r[0]);
    confere("criar de novo (mesmo zip) funciona", r[1].s2 === 1 && r[1].canvas === 1, r[1]);
    confere("criar, destruir antes de carregar e criar de novo funciona", r[2].s4 === 1 && r[2].canvas === 1 && r[2].hosts === 1 && r[2].falhas.length === 0, r[2]);
    await page.waitForTimeout(3000);
    await foto(page, "10-recriado");
    await page.evaluate(() => window.__s4.destroy());
    await page.waitForTimeout(1500); // dá tempo de o viewer terminar o descarte assíncrono
    confere("sem erros no ciclo criar/destruir/criar", erros.length === 0, erros.slice(0, 3));
    await ctx.close();
  }

  // --- zip inválido: onFalha uma vez, cena inerte ---
  for (const [nome, zip] of [["texto que não é zip", "/amostra/invalido.zip"], ["404", "/amostra/nao-existe.zip"], ["endereço sem .zip", "/amostra/avatar-sem-extensao"]]) {
    const { ctx, page } = await abrir(browser, 390, 844, "?zip=" + encodeURIComponent(zip));
    await pronto(page);
    await page.waitForTimeout(1500);
    const r = await page.evaluate(() => {
      const s = window.__harness3d.scene;
      let erro = null;
      try { s.setMode("falando"); s.wave(); s.setLevelSource(() => 0.1); s.setSimulatedTalk(true); s.setActive(false); s.setActive(true); s.destroy(); s.destroy(); } catch (e) { erro = String(e); }
      return { falhas: window.__harness3d.estado.falhas, pronto: s.layersReady(), erro, hosts: document.querySelectorAll(".pn-avatar3d").length };
    });
    confere(`zip inválido (${nome}) chama onFalha uma vez e fica inerte`, r.falhas.length === 1 && r.pronto === 0 && !r.erro && r.hosts === 0, r);
    await ctx.close();
  }

  // --- sem WebGL2 ---
  {
    const init = () => {
      const o = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (id, ...a) { return id === "webgl2" || id === "webgl" ? null : o.call(this, id, ...a); };
    };
    const { ctx, page } = await abrir(browser, 390, 844, "", {}, init);
    await pronto(page, 10000);
    const f = await page.evaluate(() => window.__harness3d.estado.falhas);
    confere("sem WebGL2 chama onFalha", f.length === 1 && /WebGL2/.test(f[0]), f);
    await ctx.close();
  }

  // --- zip por blob: (endereço sem .zip) ---
  {
    const { ctx, page, erros } = await abrir(browser, 390, 844, "?zip=" + encodeURIComponent("/amostra/invalido.zip"));
    await pronto(page);
    const r = await page.evaluate(async () => {
      const h = window.__harness3d;
      const blob = await (await fetch("/amostra/avatar.zip")).blob();
      const url = URL.createObjectURL(blob);
      const s = h.criar(url);
      await new Promise((ok) => { const i = setInterval(() => { if (s.layersReady() >= 1 || h.estado.falhas.length > 1) { clearInterval(i); ok(); } }, 100); });
      const out = { pronto: s.layersReady(), falhas: h.estado.falhas.length, canvas: document.querySelectorAll("canvas").length };
      s.destroy();
      return out;
    });
    confere("zip vindo de blob: carrega (endereço disfarçado)", r.pronto === 1 && r.falhas === 1, r);
    await ctx.close();
  }

  // --- fundo por imagem ---
  {
    const { ctx, page } = await abrir(browser, 390, 844, "?fundo=" + encodeURIComponent("/../../scene/foto-exemplo.svg"));
    await pronto(page);
    const bg = await page.evaluate(() => getComputedStyle(document.querySelector(".pn-avatar3d")).backgroundImage);
    confere("fundoUrl vira imagem de fundo", /url\(/.test(bg), bg.slice(0, 60));
    await ctx.close();
  }

  // --- limite de 30 s ---
  if (lento) {
    const { ctx, page } = await abrir(browser, 390, 844, "?zip=" + encodeURIComponent("/amostra/lento.zip"));
    await page.route("**/amostra/lento.zip", () => { /* nunca responde */ });
    await page.evaluate(() => { window.__harness3d.scene.destroy(); window.__harness3d.criar("/amostra/lento.zip"); });
    await page.waitForFunction(() => window.__harness3d.estado.falhas.length > 0, null, { timeout: 40000 });
    const f = await page.evaluate(() => window.__harness3d.estado.falhas);
    confere("passou de 30 s: onFalha uma vez", f.length === 1 && /demorou/.test(f[0]), f);
    await ctx.close();
  }

  await browser.close();
  console.log(falhou ? `\n${falhou} verificação(ões) falharam` : "\nTudo certo");
  process.exit(falhou ? 1 : 0);
})();
