/**
 * SPEC §9, cenários 6 e 7: código de acesso errado; provedor fora do ar ou microfone negado.
 * Os pais sempre recebem uma mensagem clara e a opção de tentar de novo.
 */
import {
  abrirPainel,
  contarPedidos,
  esperarEstado,
  expect,
  falarProvedorNormal,
  falasDe,
  falharProvedor,
  iniciar,
  iniciarEAtender,
  prepararAreaDosPais,
  tela,
  test,
} from "./helpers";

const CFG = { crianca: { nome: "Lucas" }, missao: "", personagem: { tipo: "papai-noel" } };

test("6. código de acesso errado: /api/sessao recusa e a tela explica", async ({ page, erros, request }) => {
  // O navegador registra no console cada resposta 401 ("Failed to load resource … 401"): é a recusa esperada deste cenário.
  erros.permitir(/status of 401/, "código errado de propósito");

  // A API recusa o código errado com 401 e uma mensagem em português.
  const r = await request.post("/api/sessao", { data: { codigo: "errado", cfg: CFG } });
  expect(r.status()).toBe(401);
  expect(await r.json()).toEqual({ error: "Código de acesso incorreto." });

  // Verificar com o código errado: a tela avisa e mantém o campo aberto.
  await prepararAreaDosPais(page, { codigo: "errado", verificar: false });
  await page.getByTestId("codigo-verificar").click();
  await expect(page.getByTestId("codigo-status")).toHaveText("Código incorreto. Confira e digite de novo.");
  await expect(page.getByTestId("codigo")).toBeVisible();

  // Iniciar com o código errado: volta para a área dos pais com a explicação e o campo do código aberto.
  await page.getByTestId("iniciar").click();
  await expect(page.getByTestId("erro")).toHaveText("Código de acesso incorreto.", { timeout: 10_000 });
  await expect(tela(page)).toHaveAttribute("data-tela", "setup");
  await expect(page.getByTestId("codigo")).toBeVisible();
  await expect(page.getByTestId("tentar-de-novo")).toBeVisible();

  // Com o código certo, "Tentar de novo" liga.
  await page.getByTestId("codigo").fill("teste123");
  await page.getByTestId("tentar-de-novo").click();
  await expect(tela(page)).toHaveAttribute("data-tela", "toque");
  await expect(page.getByTestId("atender")).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId("recusar").click();
  await expect(tela(page)).toHaveAttribute("data-tela", "setup");
  // o código certo ficou guardado
  await expect(page.getByTestId("codigo-trocar")).toBeVisible();
});

test.describe("7. provedor fora do ar ou microfone negado", () => {
  test("7a. a IA não responde a saudação: aviso aos pais no toque e Tentar de novo", async ({ page }) => {
    await prepararAreaDosPais(page);
    await falharProvedor(page, "llm-erro");
    await iniciar(page);

    // A saudação falha duas vezes (uma nova tentativa automática): os pais veem o aviso mesmo com o telefone tocando.
    const s = await esperarEstado(page, (x) => !!x.error, 15_000, "erro do provedor");
    expect(s.error).toMatchObject({ kind: "provedor", retryable: true });
    await expect(page.getByTestId("erro")).toHaveText("O Papai Noel não conseguiu atender agora. Tente de novo em instantes.");

    // O provedor volta: Tentar de novo refaz a saudação e a ligação segue.
    await falarProvedorNormal(page);
    await page.getByTestId("tentar-de-novo").click();
    await esperarEstado(page, (x) => !x.error && x.greetingReady, 10_000, "a saudação chegou na nova tentativa");
    await expect(page.getByTestId("erro")).toHaveCount(0);
    await page.getByTestId("atender").click();
    await expect(tela(page)).toHaveAttribute("data-tela", "chamada");
    await esperarEstado(page, (x) => falasDe(x, "assistant").some((t) => t.startsWith("Ho, ho, ho! Olá, Lucas!")) && x.mode === "falando", 5_000);
    await page.getByTestId("desligar").click();
    await expect(tela(page)).toHaveAttribute("data-tela", "fim");
  });

  test("7b. a IA cai no meio da conversa: aviso discreto aos pais e Tentar de novo", async ({ page }) => {
    await prepararAreaDosPais(page);
    await iniciarEAtender(page, { mudo: true });
    await esperarEstado(page, (x) => x.mode !== "falando", 15_000, "saudação terminou");

    await falharProvedor(page, "llm-erro");
    await abrirPainel(page);
    await page.getByTestId("digitar").fill("Oi Papai Noel");
    await page.getByTestId("digitar-enviar").click();
    // uma reconexão automática ("Sinal fraco…") e depois o aviso
    const s = await esperarEstado(page, (x) => !!x.error, 15_000, "erro do provedor na conversa");
    expect(s.error).toMatchObject({ kind: "provedor", retryable: true, message: "O Papai Noel não conseguiu responder agora." });
    expect(s.mode).toBe("pausado");
    expect((await page.evaluate(() => window.__ligacao?.call?.log() ?? [])).some((l) => l.includes("tentando de novo"))).toBe(true);
    await page.getByTestId("fechar-painel").click();
    await expect(page.getByTestId("erro")).toHaveText("O Papai Noel não conseguiu responder agora.");

    await falarProvedorNormal(page);
    await page.getByTestId("tentar-de-novo").click();
    await esperarEstado(page, (x) => !x.error && falasDe(x, "assistant").some((t) => t.startsWith("Ho, ho, ho! Que bom ouvir a sua voz, Lucas!")), 10_000, "respondeu depois de tentar de novo");
    await expect(page.getByTestId("erro")).toHaveCount(0);
    await page.getByTestId("desligar").click();
    await expect(tela(page)).toHaveAttribute("data-tela", "fim");
  });

  test("7c. a voz do servidor falha: a ligação segue com a voz do aparelho", async ({ page }) => {
    await prepararAreaDosPais(page);
    await falharProvedor(page, "tts-erro");
    await iniciar(page);
    await esperarEstado(page, (x) => x.greetingReady && x.deviceVoice, 10_000, "tts-fallback na saudação");
    await page.getByTestId("atender").click();
    await expect(tela(page)).toHaveAttribute("data-tela", "chamada");
    const s = await esperarEstado(page, (x) => falasDe(x, "assistant").some((t) => t.startsWith("Ho, ho, ho! Olá, Lucas!")), 5_000);
    expect(s.error).toBeNull();
    await page.getByTestId("desligar").click();
    await expect(tela(page)).toHaveAttribute("data-tela", "fim");
  });

  test("7d. microfone negado: mensagem clara aos pais e Tentar de novo", async ({ page }) => {
    await page.addInitScript(() => {
      const negar = () => Promise.reject(new DOMException("Permissão negada (teste)", "NotAllowedError"));
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", { value: negar, configurable: true });
    });
    await prepararAreaDosPais(page);

    // "Liberar microfone" explica o bloqueio.
    await page.getByTestId("liberar-mic").click();
    await expect(page.getByTestId("mic-status")).toContainText("O microfone foi bloqueado");

    // Iniciar: volta para a área dos pais com a explicação e "Tentar de novo".
    await page.getByTestId("iniciar").click();
    await expect(page.getByTestId("erro")).toHaveText(
      "O microfone está bloqueado. Libere o microfone para este site (na área dos pais ou nas configurações do navegador) e tente de novo.",
      { timeout: 20_000 },
    );
    await expect(tela(page)).toHaveAttribute("data-tela", "setup");
    await expect(page.getByTestId("tentar-de-novo")).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__ligacao?.call ?? null)).toBeNull();

    // Tentar de novo sem liberar: tenta de verdade (nova sessão) e mostra a mesma explicação, sem travar.
    const sessoes = contarPedidos(page, "/api/sessao");
    await page.getByTestId("tentar-de-novo").click();
    await expect.poll(sessoes.total, { timeout: 10_000 }).toBe(1);
    await expect(tela(page)).toHaveAttribute("data-tela", "setup", { timeout: 20_000 });
    await expect(page.getByTestId("erro")).toContainText("O microfone está bloqueado.", { timeout: 20_000 });
  });
});
