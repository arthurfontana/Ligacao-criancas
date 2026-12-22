/**
 * SPEC §9, cenário 8: desligar a qualquer momento: nada mais fala, microfone, conexão e AudioContext fechados,
 * e nenhuma nova sessão é aberta depois.
 * Um script de teste anota os microfones (MediaStream) e os AudioContext que o app abre, para conferir que fecharam.
 */
import type { Page } from "@playwright/test";
import { abrirPainel, contarPedidos, esperarEstado, expect, falasDe, iniciar, iniciarEAtender, prepararAreaDosPais, tela, test } from "./helpers";

type Recursos = { faixas: string[]; contextos: string[] };

async function anotarRecursos(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __rec: { streams: MediaStream[]; ctxs: AudioContext[] } };
    w.__rec = { streams: [], ctxs: [] };
    const md = navigator.mediaDevices;
    const gum = md.getUserMedia.bind(md);
    md.getUserMedia = async (c) => {
      const s = await gum(c);
      w.__rec.streams.push(s);
      return s;
    };
    const Orig = window.AudioContext;
    window.AudioContext = class extends Orig {
      constructor(o?: AudioContextOptions) {
        super(o);
        w.__rec.ctxs.push(this);
      }
    };
  });
}

const recursos = (page: Page): Promise<Recursos> =>
  page.evaluate(() => {
    const r = (window as unknown as { __rec: { streams: MediaStream[]; ctxs: AudioContext[] } }).__rec;
    return { faixas: r.streams.flatMap((s) => s.getTracks().map((t) => t.readyState)), contextos: r.ctxs.map((c) => c.state) };
  });

/** Durante `ms`, a saída do personagem fica em silêncio absoluto (amostras a cada ~20 ms). */
async function silencioPor(page: Page, ms: number): Promise<number> {
  return page.evaluate(async (dur) => {
    let pico = 0;
    const fim = performance.now() + dur;
    while (performance.now() < fim) {
      pico = Math.max(pico, window.__ligacao?.call?.outputLevel() ?? 0);
      await new Promise((r) => setTimeout(r, 20));
    }
    return pico;
  }, ms);
}

async function conferirTudoFechado(page: Page, sessoesDepois: () => number, motivo: string) {
  const s = await esperarEstado(page, (x) => x.phase === "encerrada", 3_000);
  expect(s.endReason).toBe(motivo);
  expect(s.mode).toBe("pausado");
  expect(s.caption).toBe("");
  expect(await silencioPor(page, 2_000), "nada mais fala depois de desligar").toBe(0);
  expect(sessoesDepois(), "nenhuma sessão nova depois de desligar").toBe(0);
  const r = await recursos(page);
  expect(r.faixas.length, "o microfone tinha sido aberto").toBeGreaterThan(0);
  expect(r.faixas.every((f) => f === "ended"), `microfone fechado (${r.faixas.join(",")})`).toBe(true);
  expect(r.contextos.length).toBeGreaterThan(0);
  expect(r.contextos.every((c) => c === "closed"), `AudioContext fechado (${r.contextos.join(",")})`).toBe(true);
}

test.describe("8. desligar a qualquer momento", () => {
  test("enquanto o Papai Noel fala", async ({ page }) => {
    await anotarRecursos(page);
    await prepararAreaDosPais(page);
    await iniciarEAtender(page);
    await esperarEstado(page, (x) => x.mode === "falando", 5_000);
    await expect.poll(() => page.evaluate(() => window.__ligacao?.call?.outputLevel() ?? 0), { intervals: [20] }).toBeGreaterThan(0.02);

    await page.getByTestId("desligar").click();
    const sessoes = contarPedidos(page, "/api/sessao");
    await conferirTudoFechado(page, sessoes.total, "crianca");
    await expect(tela(page)).toHaveAttribute("data-tela", "fim");
  });

  test("logo depois de a criança falar (resposta a caminho)", async ({ page }) => {
    await anotarRecursos(page);
    await prepararAreaDosPais(page);
    await iniciarEAtender(page);
    // Desliga no instante em que a fala da criança entra na conversa (a resposta ainda não começou).
    await page.evaluate(
      () =>
        new Promise<void>((ok) => {
          const call = window.__ligacao!.call!;
          const parar = call.subscribe((s) => {
            if (!s.transcript.some((t) => t.role === "user")) return;
            parar();
            document.querySelector<HTMLButtonElement>('[data-testid="desligar"]')!.click();
            ok();
          });
        }),
    );
    const sessoes = contarPedidos(page, "/api/sessao");
    await conferirTudoFechado(page, sessoes.total, "crianca");
    // A resposta que estava a caminho não aparece nem toca.
    const s = await esperarEstado(page, (x) => x.phase === "encerrada");
    expect(falasDe(s, "assistant").join(" ")).not.toContain("Que bom ouvir");
  });

  test("enquanto o telefone toca (Recusar) e no painel dos pais (Encerrar agora)", async ({ page }) => {
    await anotarRecursos(page);
    await prepararAreaDosPais(page);
    await iniciar(page);
    await page.getByTestId("recusar").click();
    const sessoes = contarPedidos(page, "/api/sessao");
    await expect(tela(page)).toHaveAttribute("data-tela", "setup");
    expect(await silencioPor(page, 2_000)).toBe(0);
    expect(sessoes.total()).toBe(0);
    let r = await recursos(page);
    expect(r.faixas.every((f) => f === "ended") && r.contextos.every((c) => c === "closed"), JSON.stringify(r)).toBe(true);

    // Nova ligação, encerrada pelos pais no painel secreto.
    await iniciarEAtender(page);
    await abrirPainel(page);
    await page.getByTestId("encerrar-agora").click();
    const sessoes2 = contarPedidos(page, "/api/sessao");
    await conferirTudoFechado(page, sessoes2.total, "pais");
    await expect(tela(page)).toHaveAttribute("data-tela", "fim");
    r = await recursos(page);
    // 1 da ligação recusada + 2 da atendida (atender abre um AudioContext novo); todos fechados
    expect(r.contextos.length).toBe(3);
  });
});
