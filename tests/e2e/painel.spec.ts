/**
 * SPEC §9, cenário 4: instrução "agora", "na próxima resposta" e despedida, que chama encerrar_ligacao e leva à tela de fim.
 * O microfone da criança fica no mudo para as falas do microfone falso não se misturarem com as instruções dos pais.
 */
import { abrirPainel, esperarEstado, expect, falasDe, iniciarEAtender, prepararAreaDosPais, tela, test } from "./helpers";

test("4. painel secreto: fala disso agora, usar na próxima resposta e pedir para se despedir", async ({ page }) => {
  test.setTimeout(120_000);
  await prepararAreaDosPais(page);
  await iniciarEAtender(page, { mudo: true });

  // Toque curto nos três pontinhos não abre nada.
  await page.getByTestId("pontinhos").click();
  await page.waitForTimeout(300);
  await expect(page.getByTestId("painel-secreto")).toHaveCount(0);
  // Toque longo (1,5 s) abre o painel.
  await abrirPainel(page);
  await expect(page.getByTestId("transcricao")).toContainText("Olá, Lucas!");

  // "Fala disso agora": interrompe e responde já com a instrução.
  await page.getByTestId("instr").fill("Pergunte se ele comeu a salada");
  await page.getByTestId("instr-agora").click();
  let s = await esperarEstado(
    page,
    (x) => falasDe(x, "assistant").includes("Ho, ho, ho! Os duendes me contaram uma coisa: Pergunte se ele comeu a salada."),
    10_000,
    "respondeu à instrução de agora",
  );
  expect(falasDe(s, "pais")).toContain("Pergunte se ele comeu a salada");
  await expect(page.getByTestId("transcricao")).toContainText("Os duendes me contaram uma coisa");

  // "Usar na próxima resposta": vira nota e aparece no fim das respostas seguintes.
  await page.getByTestId("instr").fill("Fale das renas");
  await page.getByTestId("instr-depois").click();
  await expect(page.getByTestId("notas")).toContainText("Fale das renas");
  s = await esperarEstado(page, (x) => x.notas.includes("Fale das renas"));
  await page.getByTestId("digitar").fill("Eu quero um dinossauro verde que ruge");
  await page.getByTestId("digitar-enviar").click();
  s = await esperarEstado(page, (x) => falasDe(x, "assistant").some((t) => t.includes("Lembrei: Fale das renas.")), 10_000, "a nota entrou na resposta seguinte");
  // o pedido chega no fim da resposta (response.done), um pouco depois do texto
  s = await esperarEstado(page, (x) => x.pedidos.includes("dinossauro verde que ruge"), 5_000, "anotar_pedido");
  await expect(page.getByTestId("pedidos")).toContainText("dinossauro verde que ruge");

  // "Pedir para se despedir": o personagem se despede e chama encerrar_ligacao → tela de fim.
  await page.getByTestId("despedir").click();
  s = await esperarEstado(page, (x) => falasDe(x, "assistant").some((t) => t.startsWith("Ho, ho, ho! Foi muito bom falar com você, Lucas.")), 10_000, "despedida");
  s = await esperarEstado(page, (x) => x.phase === "encerrando" || x.phase === "encerrada", 15_000, "encerrar_ligacao depois da fala");
  s = await esperarEstado(page, (x) => x.phase === "encerrada", 10_000);
  expect(s.endReason).toBe("personagem");
  await expect(tela(page)).toHaveAttribute("data-tela", "fim");
  await expect(page.getByTestId("tela-fim")).toBeVisible();
  await expect(page.getByTestId("duracao")).toHaveText(/^Duração \d\d:\d\d$/);
  await expect(page.getByTestId("resumo")).toHaveText("Resumo simulado: dinossauro verde que ruge.");

  // Da tela de fim volta para a área dos pais com tudo guardado.
  await page.getByTestId("area-dos-pais").click();
  await expect(tela(page)).toHaveAttribute("data-tela", "setup");
  await expect(page.getByTestId("nome")).toHaveValue("Lucas");
  await expect(page.getByTestId("codigo-trocar")).toBeVisible();
});
