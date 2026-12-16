// Voz do aparelho (speechSynthesis), usada só depois de `tts-fallback` (a voz do servidor falhou).
// Lógica de escolha da voz e dos cuidados do Chrome portada da referência (pickDevVoice / say).

export type DevVoiceLike = { name: string; lang: string };

const MASCULINA = /felipe|daniel|ricardo|ant[oô]nio|male|mascul|homem|thiago|fabio|reed|eddy|rocko/i;

/** Voz pt-BR masculina quando houver; senão a primeira pt-BR; senão a primeira em português. */
export function pickDevVoice<V extends DevVoiceLike>(voices: readonly V[]): V | null {
  const pt = voices.filter((v) => /^pt/i.test(v.lang));
  const br = pt.filter((v) => /pt[-_]BR/i.test(v.lang));
  const pool = br.length ? br : pt;
  return pool.find((v) => MASCULINA.test(v.name)) ?? pool[0] ?? null;
}

export interface DeviceVoice {
  available(): boolean;
  /** Chamar num toque (gesto): o Safari só libera a fala depois de um speak() dentro de um gesto. */
  unlock(): void;
  /** Fala uma frase (fila própria). onStart quando começa; onEnd ao terminar, falhar ou ser cancelada. */
  speak(text: string, o: { tom: number; onStart?: () => void; onEnd?: () => void }): void;
  cancel(): void;
  /** Falando ou com frase na fila. */
  speaking(): boolean;
}

const hasSS = () =>
  typeof window !== "undefined" && !!window.speechSynthesis && typeof window.SpeechSynthesisUtterance === "function";

/** Implementação real. Nada de acesso a window na criação: só dentro dos métodos. */
export function createDeviceVoice(log: (s: string) => void = () => {}): DeviceVoice {
  let unlocked = false;
  let lastCancel = 0;
  type Item = { u: SpeechSynthesisUtterance; dead: boolean; started: boolean; end: () => void };
  let items: Item[] = [];

  const voice = () => {
    try {
      return pickDevVoice(window.speechSynthesis.getVoices());
    } catch {
      return null;
    }
  };

  return {
    available: hasSS,
    unlock() {
      if (!hasSS() || unlocked) return;
      try {
        const u = new SpeechSynthesisUtterance(" ");
        u.volume = 0;
        window.speechSynthesis.speak(u);
        unlocked = true;
      } catch {
        /* sem voz do aparelho */
      }
    },
    speak(text, o) {
      text = text.trim();
      if (!text || !hasSS()) {
        o.onEnd?.();
        return;
      }
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "pt-BR";
      const v = voice();
      if (v) u.voice = v;
      u.pitch = 0.6;
      u.rate = Math.max(0.5, 0.95 * o.tom);
      u.volume = 1;
      let watchdog: ReturnType<typeof setTimeout> | null = null;
      const item: Item = {
        u,
        dead: false,
        started: false,
        end: () => {
          if (item.dead) return;
          item.dead = true;
          if (watchdog) clearTimeout(watchdog);
          items = items.filter((x) => x !== item);
          o.onEnd?.();
        },
      };
      items.push(item);
      u.onstart = () => {
        if (item.dead) return;
        item.started = true;
        o.onStart?.();
      };
      u.onend = () => item.end();
      u.onerror = (e) => {
        log(`voz do aparelho: erro ${(e as SpeechSynthesisErrorEvent).error ?? "?"}`);
        item.end();
      };
      const go = () => {
        if (item.dead) return;
        try {
          window.speechSynthesis.resume();
          window.speechSynthesis.speak(u);
        } catch {
          item.end();
        }
      };
      // Chrome: speak() logo depois de cancel() às vezes é engolido; a referência espera ~170 ms.
      const w = 170 - (Date.now() - lastCancel);
      if (w > 0) setTimeout(go, w);
      else go();
      // Se não começar em 6 s (voz travada), desiste desta frase para a ligação não ficar presa em "falando".
      watchdog = setTimeout(() => {
        if (!item.started && !item.dead) {
          log("voz do aparelho não começou a falar");
          item.end();
        }
      }, 6000);
    },
    cancel() {
      const all = items;
      items = [];
      for (const it of all) {
        it.dead = true;
        it.u.onstart = it.u.onend = it.u.onerror = null;
      }
      if (!hasSS()) return;
      try {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending || all.length) {
          window.speechSynthesis.cancel();
          lastCancel = Date.now();
        }
      } catch {
        /* nada a cancelar */
      }
    },
    speaking: () => items.length > 0,
  };
}
