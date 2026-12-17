/**
 * Ajudantes comuns dos testes ponta a ponta.
 * - `test`: igual ao do Playwright, mas falha se a página tiver `pageerror` ou `console.error` (cenário 10),
 *   salvo os erros esperados que o próprio teste declarar com `erros.permitir(regex, motivo)`.
 *   Cada teste também usa um IP próprio (x-forwarded-for) para não esbarrar no limite de ligações por hora do servidor.
 * - `prepararAreaDosPais`, `iniciarEAtender`, `estado`, `esperarEstado`: dirigem o app pelos data-testid e por window.__ligacao.
 */
import { test as base, expect, type Page, type Request } from "@playwright/test";
import type { CallState } from "../../src/lib/call/api";

export { expect };

export type Erros = {
  /** Erro esperado neste teste (o motivo fica no código, para quem ler). */
  permitir(re: RegExp, motivo: string): void;
  lista(): string[];
};

// Base aleatória por processo: rodadas seguidas contra o mesmo servidor (reuseExistingServer) não repetem IPs.
const ipBase = [Math.floor(Math.random() * 250), Math.floor(Math.random() * 250)];
let ipSeq = 0;

export const test = base.extend<{ erros: Erros }>({
  // Um IP por teste: o servidor limita a 20 ligações por hora por IP (e a suíte repetida passaria disso).
  extraHTTPHeaders: async ({}, use) => {
    ipSeq++;
    await use({ "x-forwarded-for": `10.${ipBase[0]}.${(ipBase[1] + Math.floor(ipSeq / 250)) % 250}.${ipSeq % 250}` });
  },
  erros: [
    async ({ page }, use) => {
      const vistos: string[] = [];
      const permitidos: RegExp[] = [];
      page.on("pageerror", (e) => vistos.push(`pageerror: ${e.message}`));
      page.on("console", (m) => {
        // recurso que não carregou: o endereço ajuda a achar a causa
        const onde = /Failed to load resource/.test(m.text()) && m.location()?.url ? ` (${m.location().url.slice(0, 120)})` : "";
        if (m.type() === "error") vistos.push(`console.error: ${m.text()}${onde}`);
      });
      const api: Erros = {
        permitir: (re) => void permitidos.push(re),
        lista: () => vistos.filter((v) => !permitidos.some((re) => re.test(v))),
      };
      await use(api);
      // Cenário 10: nenhum erro no console em nenhum cenário.
      expect(api.lista(), "erros no console da página").toEqual([]);
    },
    { auto: true },
  ],
});

// window.__ligacao (call, scene, tela) é declarado em src/components/App.tsx e vale para todo o projeto.

export const tela = (page: Page) => page.locator("html");

/** Estado atual da ligação (null se ainda não há ligação). */
export function estado(page: Page): Promise<CallState | null> {
  return page.evaluate(() => window.__ligacao?.call?.getState() ?? null);
}

/** Espera até `cond(estado)` ser verdade. */
export async function esperarEstado(page: Page, cond: (s: CallState) => boolean, timeout = 15_000, msg?: string): Promise<CallState> {
  let ultimo: CallState | null = null;
  await expect
    .poll(
      async () => {
        ultimo = await estado(page);
        return !!ultimo && cond(ultimo);
      },
      { timeout, intervals: [50, 100, 200], message: msg },
    )
    .toBe(true);
  return ultimo!;
}

export const falasDe = (s: CallState, role: CallState["transcript"][number]["role"]) => s.transcript.filter((t) => t.role === role).map((t) => t.text);

/** Abre o app e preenche a área dos pais: código teste123 + Verificar, nome Lucas, idade 5. */
export async function prepararAreaDosPais(page: Page, opts: { codigo?: string; verificar?: boolean } = {}) {
  const codigo = opts.codigo ?? "teste123";
  await page.goto("/");
  await expect(tela(page)).toHaveAttribute("data-tela", "setup");
  await page.getByTestId("codigo").fill(codigo);
  if (opts.verificar !== false) {
    await page.getByTestId("codigo-verificar").click();
    await expect(page.getByTestId("codigo-trocar")).toBeVisible();
  }
  await page.getByTestId("nome").fill("Lucas");
  await page.getByTestId("idade").fill("5");
  await expect(page.getByTestId("nome")).toHaveValue("Lucas");
}

/** Abre o bloco recolhido "Voz e ajustes" da área dos pais. */
export async function abrirAjustes(page: Page) {
  const bloco = page.getByTestId("ajustes");
  if (!(await bloco.evaluate((d) => (d as HTMLDetailsElement).open))) await bloco.locator("summary").click();
}

/** Toca em "Ligar agora" e espera o telefone tocar com a conexão pronta (botão Atender habilitado). */
export async function iniciar(page: Page) {
  await page.getByTestId("iniciar").click();
  await expect(tela(page)).toHaveAttribute("data-tela", "toque");
  await expect(page.getByTestId("tela-toque")).toBeVisible();
  await expect(page.getByTestId("atender")).toBeEnabled({ timeout: 15_000 });
  await esperarEstado(page, (s) => s.phase === "tocando");
}

/**
 * Iniciar + Atender: termina já na tela da chamada.
 * `mudo`: põe o microfone da criança no mudo logo ao atender (antes de o app começar a ouvir, ~350 ms depois),
 * para o microfone falso não interromper a saudação nos testes que não são sobre a voz da criança.
 */
export async function iniciarEAtender(page: Page, opts: { mudo?: boolean } = {}) {
  await iniciar(page);
  await esperarEstado(page, (s) => s.greetingReady, 15_000, "a saudação chega enquanto o telefone toca");
  await page.getByTestId("atender").click();
  await expect(tela(page)).toHaveAttribute("data-tela", "chamada");
  if (opts.mudo) {
    await page.getByTestId("mudo").click();
    await esperarEstado(page, (s) => s.muted, 2_000);
  }
  await esperarEstado(page, (s) => s.phase === "conectado");
}

/** Abre o painel secreto com o toque longo (1,5 s) nos três pontinhos. */
export async function abrirPainel(page: Page) {
  const dots = page.getByTestId("pontinhos");
  await dots.hover();
  await page.mouse.down();
  await expect(page.getByTestId("painel-secreto")).toBeVisible({ timeout: 4_000 });
  await page.mouse.up();
}

/** Conta os pedidos a uma rota da API a partir de agora. */
export function contarPedidos(page: Page, caminho: string) {
  const vistos: Request[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === caminho) vistos.push(r);
  });
  return { total: () => vistos.length };
}

/** Injeta o cabeçalho x-mock (falhas simuladas do servidor: sessao-erro, resumo-erro) em todos os pedidos à API. */
export async function falharProvedor(page: Page, flags: string) {
  await page.route("**/api/**", (r) => r.continue({ headers: { ...r.request().headers(), "x-mock": flags } }));
}

/** Tira a falha injetada por `falharProvedor`: o provedor simulado volta ao normal. */
export async function falarProvedorNormal(page: Page) {
  await page.unroute("**/api/**");
}
