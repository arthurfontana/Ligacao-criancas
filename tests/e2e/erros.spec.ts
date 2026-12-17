/**
 * SPEC §9, cenários 6 e 7: código de acesso errado; OpenAI fora do ar, conexão caindo ou microfone negado.
 * Os pais sempre recebem uma mensagem clara e a opção de tentar de novo.
 * As falhas da OpenAI são simuladas pelo servidor (cabeçalho x-mock, só com LIVE_MOCK=1) e pelo gancho
 * window.__mockRealtime.derrubar() do simulador.
 */
import { abrirPainel, contarPedidos, esperarEstado, expect, falarProvedorNormal, falasDe, falharProvedor, iniciarEAtender, prepararAreaDosPais, tela, test } from "./helpers";

const CFG = { crianca: { nome: "Lucas" }, missao: "", personagem: { tipo: "papai-noel" } };
const VOZ = { voz: "cedar", velocidade: 0.95, paciencia: "alta", interromper: true };
const SDP = "v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n";

test("6. código de acesso errado: /api/sessao recusa e a tela explica", async ({ page, erros, request }) => {
  // O navegador registra no console cada resposta 401 ("Failed to load resource … 401"): é a recusa esperada deste cenário.
  erros.permitir(/status of 401/, "código errado de propósito");

  // A API recusa o código errado com 401 e uma mensagem em português.
  const r = await request.post("/api/sessao", { data: { codigo: "errado", cfg: CFG, voz: VOZ, sdp: SDP } });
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
  await expect(page.getByTestId("atender")).toBeEnabled({ timeout: 15_000 });
  await page.getByTestId("recusar").click();
  await expect(tela(page)).toHaveAttribute("data-tela", "setup");
  // o código certo ficou guardado
  await expect(page.getByTestId("codigo-trocar")).toBeVisible();
});

test.describe("7. OpenAI fora do ar, conexão caindo ou microfone negado", () => {
  test("7a. a OpenAI não atende: volta para a área dos pais com a explicação e Tentar de novo", async ({ page, erros }) => {
    erros.permitir(/status of 502/, "OpenAI fora do ar de propósito");
    await prepararAreaDosPais(page);
    await falharProvedor(page, "sessao-erro");
    await page.getByTestId("iniciar").click();
    await expect(page.getByTestId("erro")).toHaveText("Não consegui falar com a OpenAI agora. Tente de novo em instantes.", { timeout: 10_000 });
    await expect(tela(page)).toHaveAttribute("data-tela", "setup");

    // A OpenAI volta: Tentar de novo liga.
    await falarProvedorNormal(page);
    await page.getByTestId("tentar-de-novo").click();
    await expect(tela(page)).toHaveAttribute("data-tela", "toque");
    await expect(page.getByTestId("atender")).toBeEnabled({ timeout: 15_000 });
    await page.getByTestId("atender").click();
    await page.getByTestId("mudo").click(); // a fala gravada do microfone falso não corta a saudação
    await esperarEstado(page, (x) => falasDe(x, "assistant").some((t) => t.startsWith("Ho, ho, ho! Olá, Lucas!")), 8_000);
    await page.getByTestId("desligar").click();
    await expect(tela(page)).toHaveAttribute("data-tela", "fim");
  });

  test("7b. a conexão cai no meio da conversa: tenta sozinho, avisa os pais e Tentar de novo continua", async ({ page, erros }) => {
    erros.permitir(/status of 502/, "a reconexão falha de propósito");
    await prepararAreaDosPais(page);
    await iniciarEAtender(page, { mudo: true });
    await esperarEstado(page, (x) => falasDe(x, "assistant").length > 0 && x.mode !== "falando", 15_000, "saudação terminou");

    // A conexão cai e a OpenAI está fora: uma reconexão automática ("Sinal fraco…") e depois o aviso.
    await falharProvedor(page, "sessao-erro");
    await page.evaluate(() => window.__mockRealtime?.derrubar());
    const s = await esperarEstado(page, (x) => !!x.error, 15_000, "erro depois da reconexão");
    expect(s.error).toMatchObject({ kind: "provedor", retryable: true });
    expect(s.mode).toBe("pausado");
    expect((await page.evaluate(() => window.__ligacao?.call?.log() ?? [])).some((l) => l.includes("tentando de novo"))).toBe(true);
    await expect(page.getByTestId("erro")).toHaveText("Não consegui falar com a OpenAI agora. Tente de novo em instantes.");

    // A OpenAI volta: Tentar de novo reconecta com a conversa e o personagem continua de onde parou.
    await falarProvedorNormal(page);
    await page.getByTestId("tentar-de-novo").click();
    await esperarEstado(page, (x) => !x.error && falasDe(x, "assistant").some((t) => t.includes("O sinal do Polo Norte falhou")), 10_000, "voltou");
    await expect(page.getByTestId("erro")).toHaveCount(0);
    await abrirPainel(page);
    await expect(page.getByTestId("transcricao")).toContainText("Olá, Lucas!"); // a conversa anterior continua lá
    await page.getByTestId("encerrar-agora").click();
    await expect(tela(page)).toHaveAttribute("data-tela", "fim");
  });

  test("7c. o resumo falha: a tela de fim avisa e mostra os pedidos assim mesmo", async ({ page, erros }) => {
    erros.permitir(/status of 502/, "resumo fora do ar de propósito");
    await prepararAreaDosPais(page);
    await iniciarEAtender(page, { mudo: true });
    await abrirPainel(page);
    await page.getByTestId("digitar").fill("Eu quero um dinossauro verde que ruge");
    await page.getByTestId("digitar-enviar").click();
    await esperarEstado(page, (x) => x.pedidos.includes("dinossauro verde que ruge"), 10_000);
    await falharProvedor(page, "resumo-erro");
    await page.getByTestId("encerrar-agora").click();
    await expect(tela(page)).toHaveAttribute("data-tela", "fim");
    await expect(page.getByTestId("resumo")).toContainText("Não consegui preparar o resumo agora.");
    await expect(page.getByTestId("fim-pedidos")).toContainText("dinossauro verde que ruge");
  });

  test("7d. microfone negado: mensagem clara aos pais, sem abrir sessão, e Tentar de novo", async ({ page }) => {
    await page.addInitScript(() => {
      const negar = () => Promise.reject(new DOMException("Permissão negada (teste)", "NotAllowedError"));
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", { value: negar, configurable: true });
    });
    await prepararAreaDosPais(page);
    const sessoes = contarPedidos(page, "/api/sessao");

    await page.getByTestId("iniciar").click();
    await expect(page.getByTestId("erro")).toHaveText(
      "O microfone está bloqueado. Libere o microfone para este site (no cadeado ao lado do endereço) e tente de novo.",
      { timeout: 10_000 },
    );
    await expect(tela(page)).toHaveAttribute("data-tela", "setup");
    await expect.poll(() => page.evaluate(() => window.__ligacao?.call ?? null)).toBeNull();

    // Tentar de novo sem liberar: mostra a mesma explicação, sem travar e sem gastar uma sessão da OpenAI.
    await page.getByTestId("tentar-de-novo").click();
    await expect(tela(page)).toHaveAttribute("data-tela", "setup", { timeout: 10_000 });
    await expect(page.getByTestId("erro")).toContainText("O microfone está bloqueado.");
    expect(sessoes.total()).toBe(0);
  });
});
