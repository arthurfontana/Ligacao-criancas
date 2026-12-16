/**
 * SPEC §9, cenário 5: a duração máxima leva à despedida automática.
 * Servidor da porta 3201 com CALL_MAX_MINUTES=0.3 (18 s): a despedida é pedida em maxMs − min(60 s, maxMs/2) = 9 s
 * depois de atender, e a ligação termina pelo personagem (encerrar_ligacao), bem antes do corte de segurança (maxMs + 30 s).
 */
import { esperarEstado, expect, falasDe, iniciarEAtender, prepararAreaDosPais, tela, test } from "./helpers";

// servidor curto (ver playwright.config.ts)
test.use({ baseURL: "http://localhost:3201" });

test("5. duração máxima leva à despedida automática", async ({ page }) => {
  test.setTimeout(90_000);
  await prepararAreaDosPais(page);
  await iniciarEAtender(page);
  const inicio = Date.now();

  let s = await esperarEstado(page, (x) => x.maxMinutos === 0.3, 2_000);
  // Sem nenhum toque: a despedida chega sozinha (pedida pelo controlador e reforçada pelo aviso de tempo do servidor).
  s = await esperarEstado(
    page,
    (x) => falasDe(x, "assistant").some((t) => t.startsWith("Ho, ho, ho! Foi muito bom falar com você, Lucas.")),
    30_000,
    "despedida automática",
  );
  const quando = Date.now() - inicio;
  expect(quando, "a despedida não chega antes da hora").toBeGreaterThan(8_000);

  s = await esperarEstado(page, (x) => x.phase === "encerrada", 25_000, "a ligação encerra depois da despedida");
  expect(s.endReason).toBe("personagem");
  expect(Date.now() - inicio, "terminou antes do corte de segurança (48 s)").toBeLessThan(45_000);
  await expect(tela(page)).toHaveAttribute("data-tela", "fim");
});
