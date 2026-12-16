/**
 * SPEC §9, cenário 8: desligar a qualquer momento: nada mais fala, microfone e conexão fechados.
 * Um script de teste anota os microfones (MediaStream) e os AudioContext que o app abre, para conferir que fecharam.
 */
import type { Page } from "@playwright/test";
import { abrirPainel, contarPedidos, esperarEstado, expect, falasDe, falharProvedor, iniciar, iniciarEAtender, prepararAreaDosPais, tela, test } from "./helpers";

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

async function conferirTudoFechado(page: Page, turnosDepois: () => number, motivo: string) {
  const s = await esperarEstado(page, (x) => x.phase === "encerrada", 3_000);
  expect(s.endReason).toBe(motivo);
  expect(s.mode).toBe("pausado");
  expect(s.caption).toBe("");
  expect(await silencioPor(page, 2_000), "nada mais fala depois de desligar").toBe(0);
  expect(turnosDepois(), "nenhum pedido novo a /api/turno depois de desligar").toBe(0);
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
    const turnos = contarPedidos(page, "/api/turno");
    await conferirTudoFechado(page, turnos.total, "crianca");
    await expect(tela(page)).toHaveAttribute("data-tela", "fim");
  });

  test("enquanto a resposta ainda está chegando (pedido em andamento)", async ({ page }) => {
    await anotarRecursos(page);
    await prepararAreaDosPais(page);
    // "lento": o provedor simulado espera 2 s antes de escrever a resposta (o pedido fica aberto de propósito)
    await falharProvedor(page, "lento");
    await iniciarEAtender(page);
    // Espera o VAD mandar a fala da criança e desliga com o pedido ainda aberto.
    const pedido = page.waitForRequest((r) => new URL(r.url()).pathname === "/api/turno" && (r.postData() ?? "").includes('"action":"turno"'), {
      timeout: 25_000,
    });
    await pedido;
    await esperarEstado(page, (x) => falasDe(x, "user").includes("Oi Papai Noel!"), 5_000, "a fala foi ouvida e a resposta está a caminho");
    await page.getByTestId("desligar").click();
    const turnos = contarPedidos(page, "/api/turno");
    await conferirTudoFechado(page, turnos.total, "crianca");
    // A resposta que estava chegando não aparece nem toca.
    const s = await esperarEstado(page, (x) => x.phase === "encerrada");
    expect(falasDe(s, "assistant").join(" ")).not.toContain("Que bom ouvir");
  });

  test("enquanto o telefone toca (Recusar) e no painel dos pais (Encerrar agora)", async ({ page }) => {
    await anotarRecursos(page);
    await prepararAreaDosPais(page);
    await iniciar(page);
    await page.getByTestId("recusar").click();
    const turnos = contarPedidos(page, "/api/turno");
    await expect(tela(page)).toHaveAttribute("data-tela", "setup");
    expect(await silencioPor(page, 2_000)).toBe(0);
    expect(turnos.total()).toBe(0);
    let r = await recursos(page);
    expect(r.faixas.every((f) => f === "ended") && r.contextos.every((c) => c === "closed"), JSON.stringify(r)).toBe(true);

    // Nova ligação, encerrada pelos pais no painel secreto.
    await iniciarEAtender(page);
    await abrirPainel(page);
    await page.getByTestId("encerrar-agora").click();
    const turnos2 = contarPedidos(page, "/api/turno");
    await conferirTudoFechado(page, turnos2.total, "pais");
    await expect(tela(page)).toHaveAttribute("data-tela", "fim");
    r = await recursos(page);
    expect(r.contextos.length).toBe(2);
  });
});
