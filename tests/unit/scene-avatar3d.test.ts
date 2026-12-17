import { describe, expect, it } from "vitest";
import { MOUTH_REST } from "@/lib/scene/mouth";
import {
  GRAUS,
  JAW_MAXIMO,
  ALTURA_MAX,
  ALTURA_MIN,
  BUSTO,
  NOMES_ARKIT,
  PADROES_PISCAR,
  PISCAR_MAX_MS,
  PISCAR_MIN_MS,
  PISCAR_QUADRO_MS,
  aberturaUtil,
  bocaParaBlendshapes,
  enquadrarBusto,
  envelopeAceno,
  intervaloPiscar,
  jawDaBoca,
  misturarPose,
  montarExpressao,
  novoPiscar,
  passoPiscar,
  poseDoModo,
  posturaDaCabeca,
  rostoNeutro,
  suavizar,
  vistaDoBusto,
} from "@/lib/scene/avatar3d/expressao";
import { urlAceitaPelaLib } from "@/lib/scene/avatar3d/ambiente";

/** Gerador determinístico para os testes (xorshift simples). */
function semente(n: number) {
  let s = n >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 0xffffffff;
  };
}
const fases = [0.3, 1.1, 2.2, 3.3] as const;

describe("rosto neutro", () => {
  it("tem os 52 blendshapes ARKit, todos em zero, e é um objeto novo a cada chamada", () => {
    const a = rostoNeutro();
    expect(Object.keys(a)).toHaveLength(52);
    expect(new Set(NOMES_ARKIT).size).toBe(52);
    expect(Object.values(a).every((v) => v === 0)).toBe(true);
    a.jawOpen = 1;
    expect(rostoNeutro().jawOpen).toBe(0);
  });
});

describe("abertura da boca → jawOpen", () => {
  it("repouso (0,04) dá zero; boca toda aberta dá o máximo; valores inválidos dão repouso", () => {
    expect(jawDaBoca(MOUTH_REST)).toBe(0);
    expect(jawDaBoca(0)).toBe(0);
    expect(jawDaBoca(1)).toBeCloseTo(JAW_MAXIMO, 6);
    expect(jawDaBoca(5)).toBeCloseTo(JAW_MAXIMO, 6);
    expect(jawDaBoca(Number.NaN)).toBe(0);
    expect(JAW_MAXIMO).toBeGreaterThanOrEqual(0.4);
    expect(JAW_MAXIMO).toBeLessThanOrEqual(0.55);
  });
  it("cresce de forma monótona", () => {
    let ant = -1;
    for (let a = 0; a <= 1.0001; a += 0.05) {
      const j = jawDaBoca(a);
      expect(j).toBeGreaterThanOrEqual(ant);
      ant = j;
    }
    expect(aberturaUtil(0.52)).toBeCloseTo(0.5, 2);
  });
  it("lábios: boca fechada só tem um mouthClose pequeno; aberta tem leve mouthFunnel, sempre limitados", () => {
    const fechada = bocaParaBlendshapes(MOUTH_REST, 1.2);
    expect(fechada.jawOpen).toBe(0);
    expect(fechada.mouthFunnel).toBe(0);
    expect(fechada.mouthClose).toBeGreaterThan(0);
    expect(fechada.mouthClose).toBeLessThanOrEqual(0.12);
    let maxFunil = 0;
    let variou = new Set<number>();
    for (let t = 0; t < 10; t += 0.05) {
      const b = bocaParaBlendshapes(0.8, t);
      maxFunil = Math.max(maxFunil, b.mouthFunnel);
      variou.add(Math.round(b.mouthFunnel * 1000));
      for (const v of Object.values(b)) expect(v).toBeGreaterThanOrEqual(0);
      expect(b.mouthClose).toBeLessThanOrEqual(0.12);
    }
    expect(maxFunil).toBeGreaterThan(0.02);
    expect(maxFunil).toBeLessThanOrEqual(0.3);
    expect(variou.size).toBeGreaterThan(5); // não é um valor fixo: não parece robô
  });
});

describe("piscar", () => {
  it("padrões de 7 quadros que fecham totalmente no meio", () => {
    expect(PADROES_PISCAR.length).toBeGreaterThanOrEqual(3);
    for (const p of PADROES_PISCAR) {
      expect(p).toHaveLength(7);
      expect(Math.max(...p)).toBe(1);
      expect(p[0]).toBeLessThan(0.3);
      expect(p[6]).toBeLessThan(0.3);
    }
  });
  it("o intervalo fica entre 2 e 5 s", () => {
    const r = semente(7);
    for (let i = 0; i < 200; i++) {
      const v = intervaloPiscar(r);
      expect(v).toBeGreaterThanOrEqual(PISCAR_MIN_MS);
      expect(v).toBeLessThanOrEqual(PISCAR_MAX_MS);
    }
    expect(intervaloPiscar(() => 0)).toBe(2000);
    expect(intervaloPiscar(() => 1)).toBe(5000);
  });
  it("fica aberto até a hora, fecha e abre em 7 quadros de 33 ms e agenda o próximo", () => {
    const r = semente(3);
    const s = novoPiscar(0, r);
    expect(passoPiscar(s, 10, r)).toBe(0);
    const inicio = s.proximoEm;
    const v0 = passoPiscar(s, inicio, r);
    expect(v0).toBeGreaterThan(0);
    expect(v0).toBeLessThan(0.3);
    const pico = passoPiscar(s, inicio + 3 * PISCAR_QUADRO_MS + 1, r);
    expect(pico).toBeGreaterThan(0.75);
    expect(pico).toBeLessThanOrEqual(1);
    // passou dos 7 quadros: reabriu
    expect(passoPiscar(s, inicio + 7 * PISCAR_QUADRO_MS + 5, r)).toBe(0);
    expect(s.proximoEm - (inicio + 7 * PISCAR_QUADRO_MS + 5)).toBeGreaterThanOrEqual(PISCAR_MIN_MS);
    expect(s.proximoEm - (inicio + 7 * PISCAR_QUADRO_MS + 5)).toBeLessThanOrEqual(PISCAR_MAX_MS);
  });
  it("com quadros espaçados (2 fps) ainda pisca e volta, sem travar fechado", () => {
    const r = semente(11);
    const s = novoPiscar(0, r);
    let piscou = 0;
    let anterior = 0;
    for (let t = 0; t < 60_000; t += 500) {
      const v = passoPiscar(s, t, r);
      if (v > 0 && anterior === 0) piscou++;
      anterior = v;
    }
    // em 60 s com piscar a cada 2 a 5 s, entre ~12 e ~30 piscadas; a 2 fps nem todas são vistas
    expect(piscou).toBeGreaterThanOrEqual(4);
    expect(passoPiscar(s, 120_000, r)).toBeLessThanOrEqual(1);
  });
});

describe("poses por modo", () => {
  it("ouvindo: cabeça inclinada ~3°, sorriso leve, sobrancelhas um pouco erguidas", () => {
    const p = poseDoModo("ouvindo");
    expect(Math.abs(p.rollGraus)).toBeGreaterThanOrEqual(2.5);
    expect(Math.abs(p.rollGraus)).toBeLessThanOrEqual(4);
    expect(p.sorriso).toBeGreaterThan(poseDoModo("idle").sorriso);
    expect(p.sobrancelhaInterna).toBeGreaterThan(poseDoModo("idle").sobrancelhaInterna);
    expect(p.olharCima).toBe(0);
  });
  it("pensando: olha para cima, sobrancelha interna alta e inclina para o outro lado", () => {
    const p = poseDoModo("pensando");
    const o = poseDoModo("ouvindo");
    expect(p.olharCima).toBeGreaterThan(0.3);
    expect(p.sobrancelhaInterna).toBeGreaterThan(0.3);
    expect(Math.sign(p.rollGraus)).toBe(-Math.sign(o.rollGraus));
  });
  it("falando liga o balanço; os outros modos não; modo desconhecido vira idle", () => {
    expect(poseDoModo("falando").balanco).toBe(1);
    expect(poseDoModo("ouvindo").balanco).toBe(0);
    expect(poseDoModo("pensando").balanco).toBe(0);
    expect(poseDoModo("xyz")).toEqual(poseDoModo("idle"));
  });
  it("transição suave por tempo: dois passos de 50 ms = um de 100 ms, qualquer fps", () => {
    expect(suavizar(0, 1, 0, 300)).toBe(0);
    expect(suavizar(0, 1, 1e9, 300)).toBe(1);
    const um = suavizar(0, 1, 100, 300);
    const dois = suavizar(suavizar(0, 1, 50, 300), 1, 50, 300);
    expect(dois).toBeCloseTo(um, 10);
    expect(suavizar(0.4, 1, Number.NaN, 300)).toBe(0.4);
    const a = poseDoModo("idle");
    const b = poseDoModo("ouvindo");
    const meio = misturarPose(a, b, 200);
    expect(meio.rollGraus).toBeGreaterThan(a.rollGraus);
    expect(meio.rollGraus).toBeLessThan(b.rollGraus);
    let p = a;
    for (let i = 0; i < 100; i++) p = misturarPose(p, b, 33);
    expect(p).toEqual(b);
  });
});

describe("expressão montada", () => {
  const base = { pose: poseDoModo("idle"), abertura: MOUTH_REST, piscar: 0, tSeg: 2, aceno: 0 };
  it("sempre devolve os 52 nomes, valores entre 0 e 1 e sem NaN", () => {
    for (const modo of ["idle", "ouvindo", "pensando", "falando"]) {
      for (const abertura of [0, MOUTH_REST, 0.5, 1, Number.NaN]) {
        const e = montarExpressao({ ...base, pose: poseDoModo(modo), abertura, piscar: 1.4, aceno: 1 });
        expect(Object.keys(e)).toHaveLength(52);
        for (const v of Object.values(e)) {
          expect(Number.isFinite(v)).toBe(true);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
      }
    }
  });
  it("boca em repouso: queixo parado; aberta: queixo na faixa natural", () => {
    expect(montarExpressao(base).jawOpen).toBe(0);
    const aberta = montarExpressao({ ...base, abertura: 1 });
    expect(aberta.jawOpen).toBeGreaterThan(0.4);
    expect(aberta.jawOpen).toBeLessThanOrEqual(0.55);
  });
  it("piscar fecha os dois olhos juntos", () => {
    const e = montarExpressao({ ...base, piscar: 0.9 });
    expect(e.eyeBlinkLeft).toBeCloseTo(0.9, 6);
    expect(e.eyeBlinkRight).toBeCloseTo(0.9, 6);
  });
  it("pensando levanta o olhar; ouvindo sorri mais que idle; aceno abre o sorriso", () => {
    expect(montarExpressao({ ...base, pose: poseDoModo("pensando") }).eyeLookUpLeft).toBeGreaterThan(0.3);
    expect(montarExpressao(base).eyeLookUpLeft).toBe(0);
    const idle = montarExpressao(base).mouthSmileLeft;
    expect(montarExpressao({ ...base, pose: poseDoModo("ouvindo") }).mouthSmileLeft).toBeGreaterThan(idle);
    expect(montarExpressao({ ...base, aceno: 1 }).mouthSmileLeft).toBeGreaterThan(0.7);
  });
});

describe("cabeça", () => {
  it("em idle o movimento é mínimo (menos de 1°)", () => {
    for (let t = 0; t < 30; t += 0.2) {
      const [pi, ya, ro] = posturaDaCabeca(poseDoModo("idle"), MOUTH_REST, t, 0, fases);
      expect(Math.abs(pi)).toBeLessThan(1 * GRAUS);
      expect(Math.abs(ya)).toBeLessThan(1 * GRAUS);
      expect(Math.abs(ro)).toBeLessThan(0.01 * GRAUS);
    }
  });
  it("ouvindo e pensando inclinam para lados opostos", () => {
    const [, , o] = posturaDaCabeca(poseDoModo("ouvindo"), MOUTH_REST, 0, 0, fases);
    const [, , p] = posturaDaCabeca(poseDoModo("pensando"), MOUTH_REST, 0, 0, fases);
    expect(o * p).toBeLessThan(0);
    expect(Math.abs(o)).toBeGreaterThan(2 * GRAUS);
  });
  it("falando balança suave (nunca passa de ~6°) e o aceno segue a boca", () => {
    let maxAbs = 0;
    for (let t = 0; t < 60; t += 0.1) {
      for (const v of posturaDaCabeca(poseDoModo("falando"), 1, t, 0, fases)) maxAbs = Math.max(maxAbs, Math.abs(v));
    }
    expect(maxAbs).toBeGreaterThan(0.5 * GRAUS);
    expect(maxAbs).toBeLessThan(6 * GRAUS);
    const fechada = posturaDaCabeca(poseDoModo("falando"), MOUTH_REST, 5, 0, fases)[0];
    const aberta = posturaDaCabeca(poseDoModo("falando"), 1, 5, 0, fases)[0];
    expect(aberta).toBeGreaterThan(fechada); // cabeça desce junto com a boca abrindo
  });
  it("aceno: balança a cabeça durante a janela e termina em zero", () => {
    expect(envelopeAceno(0, -1, 1600)).toBe(0);
    expect(envelopeAceno(100, 100, 1600)).toBe(0);
    expect(envelopeAceno(100 + 800, 100, 1600)).toBe(1);
    expect(envelopeAceno(100 + 1600, 100, 1600)).toBe(0);
    expect(envelopeAceno(100 + 5000, 100, 1600)).toBe(0);
    expect(envelopeAceno(100 + 800, 100, 0)).toBe(0);
    let maxPitch = 0;
    for (let t = 0; t < 2; t += 0.02) maxPitch = Math.max(maxPitch, Math.abs(posturaDaCabeca(poseDoModo("idle"), MOUTH_REST, t, 1, fases)[0]));
    expect(maxPitch).toBeGreaterThan(3 * GRAUS);
    expect(maxPitch).toBeLessThan(6 * GRAUS);
  });
});

describe("enquadramento do busto", () => {
  /** Posição vertical (0 = topo da tela, 1 = base) de um ponto do avatar dado em fração da vista padrão. */
  const naTela = (y: number, e: { centroY: number; altura: number }) => (y - (e.centroY - e.altura / 2)) / e.altura;

  it("retrato de celular: cabeça ocupa ~80% da largura, ombros encostam embaixo e o cabelo aparece inteiro", () => {
    const a = 390 / 844;
    const e = enquadrarBusto(a);
    expect((BUSTO.larguraCabeca / (e.altura * a))).toBeGreaterThanOrEqual(0.75);
    expect((BUSTO.larguraCabeca / (e.altura * a))).toBeLessThanOrEqual(0.9);
    expect(naTela(BUSTO.base, e)).toBeGreaterThan(0.97);
    expect(naTela(BUSTO.topo, e)).toBeGreaterThan(0.1); // sobra espaço acima do cabelo
  });
  it("paisagem: mesma altura do retrato (rosto inteiro, nada cortado em cima nem embaixo)", () => {
    for (const a of [4 / 3, 16 / 9, 21 / 9]) {
      const e = enquadrarBusto(a);
      expect(e.altura).toBeGreaterThanOrEqual(ALTURA_MIN);
      expect(e.altura).toBeLessThanOrEqual(ALTURA_MAX);
      expect(naTela(BUSTO.topo, e)).toBeGreaterThan(0.05);
      expect(naTela(BUSTO.topo, e)).toBeLessThan(0.5);
      expect(naTela(BUSTO.base, e)).toBeGreaterThan(0.95);
    }
  });
  it("telas muito estreitas afastam (até o limite) para a cabeça não sair dos lados", () => {
    const larga = enquadrarBusto(0.46).altura;
    const estreita = enquadrarBusto(0.3).altura;
    expect(estreita).toBeGreaterThan(larga);
    expect(estreita).toBeLessThanOrEqual(ALTURA_MAX);
  });
  it("aspecto inválido cai no retrato do celular", () => {
    expect(enquadrarBusto(Number.NaN)).toEqual(enquadrarBusto(390 / 844));
    expect(enquadrarBusto(0)).toEqual(enquadrarBusto(390 / 844));
    expect(enquadrarBusto(-3)).toEqual(enquadrarBusto(390 / 844));
  });
  it("a vista não depende do aspecto da câmera e centraliza na horizontal", () => {
    const v = vistaDoBusto({ centroY: 0.47, altura: 0.5 });
    expect(v.fullWidth).toBeCloseTo(2, 9);
    expect(v.fullHeight).toBeCloseTo(2, 9);
    expect(v.x).toBeCloseTo((v.fullWidth - v.width) / 2, 9);
    expect(v.y).toBeCloseTo(0.47 * 2 - 0.5, 9);
  });
});

describe("endereço do zip", () => {
  it("só http(s) com .zip no caminho vai direto para a biblioteca", () => {
    expect(urlAceitaPelaLib("https://x.com/a/b/Jack.zip")).toBe(true);
    expect(urlAceitaPelaLib("http://localhost:3000/avatares/ana.zip?v=2")).toBe(true);
    expect(urlAceitaPelaLib("blob:https://x.com/1234-5678")).toBe(false);
    expect(urlAceitaPelaLib("data:application/zip;base64,AAAA")).toBe(false);
    expect(urlAceitaPelaLib("https://x.com/api/avatar/123")).toBe(false);
  });
});
