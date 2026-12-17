// Foto viva: malha, campos de deformação e "vida" do rosto, sem navegador.
// O rosto de teste é o modelo canônico do MediaPipe (Apache-2.0) projetado numa foto de 600×800.
import { describe, expect, it } from "vitest";
import rostoCanonico from "./fixtures/rosto-canonico.json";
import { rostoValido, type Rosto } from "@/lib/rosto/tipos";
import { construirMalha, deformar, enquadrar, POSE_REPOUSO, PONTOS_ROSTO, type Malha, type Pose } from "@/lib/scene/vivo/malha";
import { aberturaDaBoca, ALVOS, criarAnimador, curvaPiscar } from "@/lib/scene/vivo/animacao";

const rosto = rostoCanonico as Rosto;
const malha = construirMalha(rosto);

const pose = (p: Partial<Pose>): Pose => ({ ...POSE_REPOUSO, ...p });
const posicoes = (p: Partial<Pose>) => deformar(malha, pose(p), new Float32Array(malha.n * 2));
const ponto = (pos: Float32Array, k: number) => [pos[k * 2], pos[k * 2 + 1]] as const;
const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * Triângulos que viram do avesso (a malha "dobra"): o sinal da área muda em relação ao repouso.
 * Um triângulo que só achata (área ~0, como dentro do olho fechado) não conta.
 * Devolve quantos viraram e a área (px²) que eles ocupam depois de virar.
 */
function dobras(m: Malha, pos: Float32Array): { n: number; area: number } {
  let n = 0;
  let total = 0;
  const area = (p: Float32Array, a: number, b: number, c: number) =>
    (p[b * 2] - p[a * 2]) * (p[c * 2 + 1] - p[a * 2 + 1]) - (p[c * 2] - p[a * 2]) * (p[b * 2 + 1] - p[a * 2 + 1]);
  for (let i = 0; i < m.tri.length; i += 3) {
    const [a, b, c] = [m.tri[i], m.tri[i + 1], m.tri[i + 2]];
    const antes = area(m.repouso, a, b, c);
    if (Math.abs(antes) < 0.5) continue; // já degenerado na foto
    const depois = area(pos, a, b, c);
    if (Math.sign(depois) !== Math.sign(antes) && Math.abs(depois) > 0.05 * Math.abs(antes) + 0.5) {
      n++;
      total += Math.abs(depois) / 2;
    }
  }
  return { n, area: total };
}

describe("malha da foto viva", () => {
  it("o rosto de teste é válido", () => {
    expect(rostoValido(rosto)).toBe(true);
  });

  it("monta rosto + anéis + grade, com índices e coordenadas de textura válidos", () => {
    expect(malha.n).toBeGreaterThan(PONTOS_ROSTO);
    expect(malha.tri.length % 3).toBe(0);
    for (const i of malha.tri) expect(i).toBeLessThan(malha.n);
    for (const v of malha.uv) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    for (const v of malha.repouso) expect(Number.isFinite(v)).toBe(true);
    // régua: distância entre os olhos do modelo canônico (~9 cm × 20 px/cm)
    expect(malha.D).toBeGreaterThan(120);
    expect(malha.D).toBeLessThan(220);
    expect(malha.anelBoca.length).toBe(20);
  });

  it("cobre a foto inteira até as bordas", () => {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let k = 0; k < malha.n; k++) {
      x0 = Math.min(x0, malha.repouso[k * 2]);
      x1 = Math.max(x1, malha.repouso[k * 2]);
      y0 = Math.min(y0, malha.repouso[k * 2 + 1]);
      y1 = Math.max(y1, malha.repouso[k * 2 + 1]);
    }
    expect(x0).toBeLessThanOrEqual(0.5);
    expect(y0).toBeLessThanOrEqual(0.5);
    expect(x1).toBeGreaterThanOrEqual(rosto.w - 0.5);
    expect(y1).toBeGreaterThanOrEqual(rosto.h - 0.5);
  });

  it("em repouso não mexe em nada", () => {
    const pos = posicoes({});
    for (let i = 0; i < pos.length; i++) expect(pos[i]).toBeCloseTo(malha.repouso[i], 3);
  });

  it("boca aberta: o lábio de baixo desce, o de cima quase não sai do lugar, nariz e testa parados", () => {
    const pos = posicoes({ boca: 1 });
    const desce = (k: number) => pos[k * 2 + 1] - malha.repouso[k * 2 + 1];
    expect(desce(14)).toBeGreaterThan(0.15 * malha.D); // lábio de baixo (dentro)
    expect(desce(13)).toBeLessThanOrEqual(0); // lábio de cima sobe um pouco
    expect(desce(13)).toBeGreaterThan(-0.05 * malha.D);
    expect(Math.abs(desce(1))).toBeLessThan(0.01 * malha.D); // ponta do nariz
    expect(Math.abs(desce(10))).toBeLessThan(0.001 * malha.D); // testa
    // abre mais no meio que nos cantos
    expect(desce(14)).toBeGreaterThan(desce(78) * 1.5);
  });

  it("piscar fecha o olho certo", () => {
    const pos = posicoes({ piscarDir: 1 });
    const antes = dist(ponto(malha.repouso, 159), ponto(malha.repouso, 145));
    expect(dist(ponto(pos, 159), ponto(pos, 145))).toBeLessThan(antes * 0.25);
    // o outro olho continua aberto
    expect(dist(ponto(pos, 386), ponto(pos, 374))).toBeCloseTo(dist(ponto(malha.repouso, 386), ponto(malha.repouso, 374)), 3);
  });

  it("sobrancelha sobe e sorriso puxa os cantos para fora e para cima", () => {
    const sob = posicoes({ sobrancelha: 1 });
    expect(sob[105 * 2 + 1]).toBeLessThan(malha.repouso[105 * 2 + 1] - 0.04 * malha.D);
    const sor = posicoes({ sorriso: 1 });
    // 61 fica do lado esquerdo da foto: "para fora" é para a esquerda
    expect(sor[61 * 2]).toBeLessThan(malha.repouso[61 * 2]);
    expect(sor[291 * 2]).toBeGreaterThan(malha.repouso[291 * 2]);
    expect(sor[61 * 2 + 1]).toBeLessThan(malha.repouso[61 * 2 + 1]);
  });

  it("nenhum triângulo vira do avesso nas expressões extremas", () => {
    const extremas: Partial<Pose>[] = [
      { boca: 1 },
      { piscarDir: 1, piscarEsq: 1 },
      { sobrancelha: 1, sorriso: 1 },
      { boca: 1, sorriso: 1, piscarDir: 1, respiracao: 1 },
    ];
    for (const p of extremas) expect(dobras(malha, posicoes(p)).n, JSON.stringify(p)).toBe(0);
  });

  it("girando a cabeça, só somem de lado triângulos minúsculos (asa do nariz), sem dobra visível", () => {
    // a cabeça do animador não passa de ~3° em cada eixo
    const giros: Partial<Pose>[] = [
      { guinada: 0.05, arfagem: -0.055, rolagem: 0.055, boca: 0.7, respiracao: 1 },
      { guinada: -0.05, arfagem: 0.055, rolagem: -0.055, boca: 0.4 },
    ];
    for (const p of giros) expect(dobras(malha, posicoes(p)).area, JSON.stringify(p)).toBeLessThan(5);
  });

  it("enquadra cobrindo a tela inteira, com os olhos perto de 38% da altura", () => {
    for (const [tw, th] of [
      [390, 844],
      [1280, 720],
      [600, 800],
    ]) {
      const { s, ox, oy } = enquadrar(malha, tw, th);
      expect(rosto.w * s).toBeGreaterThanOrEqual(tw);
      expect(rosto.h * s).toBeGreaterThanOrEqual(th);
      expect(ox).toBeLessThanOrEqual(0);
      expect(oy).toBeLessThanOrEqual(0);
      expect(ox + rosto.w * s).toBeGreaterThanOrEqual(tw - 1e-6);
      expect(oy + rosto.h * s).toBeGreaterThanOrEqual(th - 1e-6);
    }
    const { s, oy } = enquadrar(malha, 390, 844);
    expect(Math.abs(malha.olhos[1] * s + oy - 844 * 0.38)).toBeLessThan(844 * 0.1);
  });
});

describe("vida do rosto", () => {
  it("abertura da boca: fechada em repouso, cresce com o som e tem teto", () => {
    expect(aberturaDaBoca(0)).toBe(0);
    expect(aberturaDaBoca(0.04)).toBe(0);
    expect(aberturaDaBoca(0.5)).toBeGreaterThan(aberturaDaBoca(0.2));
    expect(aberturaDaBoca(1)).toBeLessThanOrEqual(0.85);
  });

  it("curva do piscar: começa e termina aberta, fecha no meio", () => {
    expect(curvaPiscar(0)).toBeCloseTo(0, 2);
    expect(curvaPiscar(1)).toBeCloseTo(0, 2);
    const pico = Math.max(...Array.from({ length: 21 }, (_, i) => curvaPiscar(i / 20)));
    expect(pico).toBeGreaterThan(0.95);
  });

  // gerador determinístico para os testes
  const semente = (s: number) => () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  const rodar = (passos: number, a = criarAnimador(semente(7)), inicio = 0, abertura = 0) => {
    let p = POSE_REPOUSO;
    for (let i = 1; i <= passos; i++) p = a.update(inicio + i * 16, 16, abertura);
    return p;
  };

  it("pisca de vez em quando e nunca sai dos limites", () => {
    const a = criarAnimador(semente(3));
    let piscou = 0;
    for (let i = 1; i <= 60 * 20; i++) {
      const p = a.update(i * 16, 16, 0.3 + 0.3 * Math.sin(i / 7));
      for (const v of Object.values(p)) expect(Number.isFinite(v)).toBe(true);
      expect(p.boca).toBeGreaterThanOrEqual(0);
      expect(p.boca).toBeLessThanOrEqual(1);
      expect(Math.abs(p.rolagem)).toBeLessThan(0.15);
      if (p.piscarDir > 0.9) piscou++;
    }
    expect(piscou).toBeGreaterThan(0); // 20 s de conversa: piscou alguma vez
  });

  it("pensando olha para cima; ouvindo inclina a cabeça; aceno sorri", () => {
    const pensa = criarAnimador(semente(11));
    pensa.setMode("pensando");
    expect(rodar(120, pensa).arfagem).toBeLessThan(0);
    expect(ALVOS.pensando.sobrancelha).toBeGreaterThan(ALVOS.idle.sobrancelha);

    const ouve = criarAnimador(semente(11));
    ouve.setMode("ouvindo");
    const p = rodar(120, ouve);
    expect(p.sorriso).toBeGreaterThan(0.1);

    const acena = criarAnimador(semente(11));
    acena.wave(1600, 0);
    expect(rodar(40, acena).sorriso).toBeGreaterThan(0.4);
  });

  it("a boca segue a abertura do motorista", () => {
    expect(rodar(30, criarAnimador(semente(5)), 0, 0.8).boca).toBeGreaterThan(0.5);
    expect(rodar(30, criarAnimador(semente(5)), 0, 0).boca).toBeLessThan(0.05);
  });
});
