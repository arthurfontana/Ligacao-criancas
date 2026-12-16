// Verifica o <SceneView> (React 19, StrictMode) no navegador. Harness no ar na porta 5174:
//   node tests/harness/scene/verificar-react.cjs
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 390, height: 844 } });
  const erros = [];
  page.on("console", (m) => m.type() === "error" && erros.push(m.text()));
  page.on("pageerror", (e) => erros.push(e.message));
  await page.goto("http://localhost:5174/react.html");
  await page.waitForFunction(() => window.__react.scene && window.__react.scene.layersReady() >= 13, null, { timeout: 20000 });
  const r = {};
  r.vistas = await page.evaluate(() => document.querySelectorAll(".pn-view").length);
  r.ativoVisivel = await page.evaluate(() => getComputedStyle(document.querySelector(".pn-view")).visibility);
  await page.evaluate(() => window.__react.ativar(false));
  await page.waitForTimeout(200);
  r.inativoVisivel = await page.evaluate(() => getComputedStyle(document.querySelector(".pn-view")).visibility);
  await page.evaluate(() => window.__react.ativar(true));
  await page.evaluate(() => window.__react.trocar({ fotoUrl: "/foto-exemplo.svg" }));
  await page.waitForFunction(() => window.__react.scene.layersTotal() === 1 && window.__react.scene.layersReady() === 1);
  r.apos = await page.evaluate(() => ({ vistas: document.querySelectorAll(".pn-view").length, foto: document.querySelectorAll(".pn-photo").length }));
  await page.evaluate(() => window.__react.trocar("papai-noel"));
  await page.waitForFunction(() => window.__react.scene.layersTotal() === 13 && window.__react.scene.layersReady() === 13);
  r.final = await page.evaluate(() => ({ vistas: document.querySelectorAll(".pn-view").length, eventos: window.__react.eventos }));
  console.log(JSON.stringify(r));
  const ok = r.vistas === 1 && r.ativoVisivel === "visible" && r.inativoVisivel === "hidden" && r.apos.vistas === 1 && r.apos.foto === 1 && r.final.vistas === 1 && erros.length === 0;
  console.log(ok ? "OK SceneView" : "FALHA SceneView", erros);
  await b.close();
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
