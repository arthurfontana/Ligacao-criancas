// Ambiente do navegador usado pelo controlador (tela acesa, visibilidade, vibração, internet).
// Injetável: os testes usam um ambiente falso. Nada de acesso a window no topo.
import { liveSupported } from "./audio-out";

export interface CallEnv {
  supported(): boolean;
  vibrate(p: number | number[]): void;
  /** Pede a tela acesa. Devolve a função de liberar (ou null se o navegador não deixou). */
  wakeLock(): Promise<(() => void) | null>;
  /** Avisa quando a aba fica visível/escondida. Devolve a função de cancelar. */
  onVisibility(fn: (visible: boolean) => void): () => void;
}

type WakeLockSentinelLike = { release(): Promise<void> };

export async function requestWakeLock(): Promise<(() => void) | null> {
  try {
    const wl = (navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<WakeLockSentinelLike> } })
      .wakeLock;
    if (!wl) return null;
    const lock = await wl.request("screen");
    return () => void lock.release().catch(() => {});
  } catch {
    return null; // sem Wake Lock, aba escondida ou economia de bateria: segue sem
  }
}

export function browserEnv(): CallEnv {
  return {
    supported: liveSupported,
    vibrate(p) {
      try {
        navigator.vibrate?.(p);
      } catch {
        /* sem vibração (iPhone) */
      }
    },
    wakeLock: requestWakeLock,
    onVisibility(fn) {
      if (typeof document === "undefined") return () => {};
      const h = () => fn(document.visibilityState !== "hidden");
      document.addEventListener("visibilitychange", h);
      return () => document.removeEventListener("visibilitychange", h);
    },
  };
}
