/**
 * Foto viva, "vida" do rosto (puro, testável): a cada quadro transforma o modo da conversa, a abertura da boca
 * e o tempo numa pose (malha.ts). Piscar com ritmo natural, cabeça em balanço lento que nunca se repete,
 * inclinação ao ouvir, olhar "para cima" ao pensar, aceno com sorriso ao atender e ao se despedir.
 * Tudo com transições suaves e independente da taxa de quadros.
 */
import type { SceneMode } from "../api";
import { MOUTH_REST } from "../mouth";
import { POSE_REPOUSO, type Pose } from "./malha";

const GRAU = Math.PI / 180;

/** Alvos por modo (cabeça em graus, demais 0..1). */
type Alvo = { rolagem: number; arfagem: number; guinada: number; sobrancelha: number; sorriso: number; balanco: number };
export const ALVOS: Record<SceneMode, Alvo> = {
  idle: { rolagem: 0, arfagem: 0, guinada: 0, sobrancelha: 0, sorriso: 0.12, balanco: 0.7 },
  ouvindo: { rolagem: 2.6, arfagem: 0.8, guinada: -0.8, sobrancelha: 0.18, sorriso: 0.28, balanco: 0.9 },
  pensando: { rolagem: -2.4, arfagem: -2.6, guinada: 1.6, sobrancelha: 0.5, sorriso: 0.06, balanco: 0.6 },
  falando: { rolagem: 0, arfagem: 0, guinada: 0, sobrancelha: 0.1, sorriso: 0.16, balanco: 1.25 },
};

/** Boca: abertura do motorista (0..1, repouso 0,04) → abertura da pose. Abaixo do repouso fica fechada. */
export function aberturaDaBoca(abertura: number): number {
  if (!Number.isFinite(abertura)) return 0;
  const x = Math.max(0, (abertura - MOUTH_REST) / (1 - MOUTH_REST));
  // a malha abre ~0,3 D no máximo: fala normal fica no meio, sem escancarar
  return Math.min(1, x * 0.85);
}

/** Curva de um piscar (0..1 → fechamento 0..1): fecha rápido (~40%), abre mais devagar. */
export function curvaPiscar(t: number): number {
  if (t <= 0 || t >= 1) return 0;
  return t < 0.4 ? Math.sin((t / 0.4) * (Math.PI / 2)) : Math.cos(((t - 0.4) / 0.6) * (Math.PI / 2));
}

export interface Animador {
  setMode(m: SceneMode): void;
  /** Aceno: sorriso largo + aceno de cabeça por `ms`. */
  wave(ms?: number, agora?: number): void;
  /** Avança e devolve a pose. `abertura` = boca do motorista (0..1). */
  update(agora: number, dtMs: number, abertura: number): Pose;
}

/** `aleatorio` injetável para os testes. */
export function criarAnimador(aleatorio: () => number = Math.random): Animador {
  let modo: SceneMode = "idle";
  const atual = { ...ALVOS.idle };
  const pose: Pose = { ...POSE_REPOUSO };
  let proximoPiscar = 1200 + aleatorio() * 2000;
  let piscarInicio = -1;
  let piscarDuplo = false;
  const DUR_PISCAR = 230;
  let aceno = { ini: -1, fim: -1 };
  let fala = 0; // envoltória da fala (para o aceno de cabeça acompanhar as sílabas)
  const fase = [aleatorio(), aleatorio(), aleatorio(), aleatorio(), aleatorio()].map((f) => f * Math.PI * 2);

  return {
    setMode(m) {
      modo = m;
    },
    wave(ms = 1600, agora = performance.now()) {
      aceno = { ini: agora, fim: agora + Math.max(400, ms) };
    },
    update(agora, dtMs, abertura) {
      const dt = Math.max(0, Math.min(100, Number.isFinite(dtMs) ? dtMs : 16));
      const k = 1 - Math.exp(-dt / 320); // transições de modo (~0,3 s)
      const alvo = ALVOS[modo];
      for (const c of Object.keys(alvo) as (keyof Alvo)[]) atual[c] += (alvo[c] - atual[c]) * k;

      const t = agora / 1000;
      const b = atual.balanco;
      // balanço: senos de frequências sem relação (nunca "loopa")
      const guinada = atual.guinada + b * (0.9 * Math.sin(2 * Math.PI * 0.13 * t + fase[0]) + 0.5 * Math.sin(2 * Math.PI * 0.31 * t + fase[1]));
      let arfagem = atual.arfagem + b * (0.6 * Math.sin(2 * Math.PI * 0.17 * t + fase[2]) + 0.3 * Math.sin(2 * Math.PI * 0.43 * t + fase[3]));
      let rolagem = atual.rolagem + b * 0.6 * Math.sin(2 * Math.PI * 0.11 * t + fase[4]);

      const boca = aberturaDaBoca(abertura);
      // falando: pequeno aceno que acompanha a fala e sobrancelhas que dão ênfase
      fala += (boca - fala) * (1 - Math.exp(-dt / 140));
      arfagem += fala * 2.2 * (modo === "falando" ? 1 : 0.4);
      let sobrancelha = atual.sobrancelha + (modo === "falando" ? fala * 0.35 : 0);
      let sorriso = atual.sorriso;

      if (aceno.ini >= 0 && agora < aceno.fim) {
        const u = (agora - aceno.ini) / (aceno.fim - aceno.ini);
        const env = Math.sin(Math.PI * Math.min(1, u * 1.15));
        sorriso = Math.max(sorriso, 0.85 * env);
        sobrancelha = Math.max(sobrancelha, 0.45 * env);
        arfagem += 4.5 * Math.sin(u * Math.PI * 3) * env; // "sim" com a cabeça
        rolagem += 2 * env;
      }

      // piscar: a cada 2,2–5,5 s; às vezes duas vezes seguidas; menos quando pensa (olhar para cima)
      if (piscarInicio < 0 && agora >= proximoPiscar) {
        piscarInicio = agora;
        piscarDuplo = aleatorio() < 0.15;
      }
      let piscar = 0;
      if (piscarInicio >= 0) {
        const u = (agora - piscarInicio) / DUR_PISCAR;
        piscar = curvaPiscar(u);
        if (u >= 1) {
          if (piscarDuplo) {
            piscarDuplo = false;
            piscarInicio = agora + 60;
          } else {
            piscarInicio = -1;
            proximoPiscar = agora + (modo === "pensando" ? 3200 : 2200) + aleatorio() * 3300;
          }
        }
      }

      pose.boca = boca;
      pose.piscarDir = piscar;
      pose.piscarEsq = piscar;
      pose.sobrancelha = Math.min(1, Math.max(0, sobrancelha));
      pose.sorriso = Math.min(1, Math.max(0, sorriso));
      pose.guinada = guinada * GRAU;
      pose.arfagem = arfagem * GRAU;
      pose.rolagem = rolagem * GRAU;
      pose.respiracao = 0.5 + 0.5 * Math.sin(2 * Math.PI * (t / 4.3) + fase[0]);
      return pose;
    },
  };
}
