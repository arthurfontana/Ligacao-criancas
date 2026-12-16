// Verificação no Chromium headless (microfone falso com a fala de tests/e2e/fixtures/fala-crianca.wav).
// Uso: (com o Vite do harness rodando na 5175) node tests/harness/call/verificar.cjs
const { chromium } = require("playwright");
const path = require("node:path");

const WAV = path.resolve(__dirname, "../../e2e/fixtures/fala-crianca.wav");
const URL = "http://localhost:5175/";
const ok = (c, m) => console.log(`${c ? "OK  " : "FALHOU"} ${m}`) || (c ? 0 : 1);

(async () => {
  const browser = await chromium.launch({
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${WAV}`, "--autoplay-policy=no-user-gesture-required"],
  });
  const page = await browser.newPage();
  const erros = [];
  page.on("pageerror", (e) => erros.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && erros.push(`console: ${m.text()}`));
  let falhas = 0;
  const st = () => page.evaluate(() => window.__h.state());
  const esperar = async (fn, ms, passo = 100) => {
    const fim = Date.now() + ms;
    while (Date.now() < fim) {
      if (await fn()) return true;
      await page.waitForTimeout(passo);
    }
    return false;
  };

  await page.goto(URL);
  await page.click("#iniciar");
  const t0 = Date.now();
  falhas += ok(await esperar(async () => (await st())?.phase === "tocando", 30000), `VAD carregou de /vad/ e o telefone toca (${Date.now() - t0} ms)`);
  falhas += ok(await esperar(async () => (await st())?.greetingReady, 10000), "saudação pronta durante o toque");
  falhas += ok((await page.evaluate(() => window.__h.peak())) < 0.005, "nada da saudação sai antes do Atender (analisador em silêncio)");

  await page.click("#atender");
  falhas += ok(await esperar(async () => (await st())?.mode === "falando", 3000, 20), "atendeu: falando");
  const cap = (await st()).caption;
  falhas += ok(cap === "Ho, ho, ho! Olá!", `legenda da 1ª frase: "${cap}"`);
  await page.waitForTimeout(500);
  const peak = await page.evaluate(() => window.__h.peak());
  falhas += ok(peak > 0.02, `AnalyserNode mede a voz (pico ${peak.toFixed(3)})`);
  // (o microfone falso repete uma fala: ela pode interromper a saudação — barge-in real)
  // 2,7 s de áudio a 0,88× ≈ 3,1 s
  falhas += ok(await esperar(async () => (await st())?.caption === "Como você está?", 4000), "legenda troca quando a 2ª frase começa");
  falhas += ok(await esperar(async () => ["ouvindo", "pensando"].includes((await st())?.mode), 6000), `voz terminou: ${(await st()).mode}`);

  // O microfone falso repete a fala: o VAD deve mandar um turno com WAV.
  const turnou = await esperar(async () => {
    const s = await (await fetch("http://localhost:5175/api/_stats", { method: "POST" })).json();
    return s.turnos.some((t) => t === "turno+wav");
  }, 20000, 300);
  falhas += ok(turnou, "VAD detectou a fala do microfone falso e mandou o turno com WAV");
  if (turnou) falhas += ok(await esperar(async () => (await st())?.transcript.length >= 3, 5000), "heard + resposta na transcrição");

  await page.click("#desligar");
  await page.waitForTimeout(300);
  const fim = await st();
  falhas += ok(fim.phase === "encerrada" && fim.endReason === "pais", "desligou");
  const ctxs = await page.evaluate(() => window.__h.ctxs());
  falhas += ok(ctxs.length === 1, `um só AudioContext (${ctxs.length})`);
  falhas += ok(ctxs.every((s) => s === "closed"), `AudioContext fechado (${ctxs.join(",")})`);
  await page.evaluate(() => window.__h.resetPeak());
  await page.waitForTimeout(1500);
  falhas += ok((await page.evaluate(() => window.__h.peak())) === 0, "nada mais fala depois de desligar");
  falhas += ok(erros.length === 0, `sem erros no console${erros.length ? ": " + erros.join(" | ") : ""}`);
  const reg = (await page.evaluate(() => window.__h.log())).join("\n");
  console.log(/interrompido pela criança/.test(reg) ? "OK   (houve barge-in pela fala do microfone falso)" : "--   (sem barge-in nesta rodada)");
  console.log("\nregistro:\n" + (await page.evaluate(() => window.__h.log())).join("\n"));
  await browser.close();
  process.exit(falhas ? 1 : 0);
})();
