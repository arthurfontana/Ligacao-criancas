/**
 * Ligação e cena FALSAS, só para ver e fotografar as telas sem servidor nem microfone.
 * Só são usadas com `?fake=1` na URL (ver integracao.ts). Parâmetros extras:
 *   fakeerr=codigo|microfone|provedor|rede   falha no prepare (ou, para "provedor", durante o toque)
 *   fakevoz=1                                 a saudação e as respostas chegam mais devagar
 * No console: `__ligacao.call.__patch({ mode: "pensando", reconnecting: true })` muda o estado à mão.
 */
import type { CallController, CallError, CallOptions, CallState, EndReason, TranscriptItem } from "@/lib/call/api";
import type { Scene, SceneMode } from "@/lib/scene/api";

export function fakeAtivo(): boolean {
  try {
    return typeof window !== "undefined" && new URLSearchParams(window.location.search).get("fake") === "1";
  } catch {
    return false;
  }
}

function param(nome: string): string | null {
  try {
    return new URLSearchParams(window.location.search).get(nome);
  } catch {
    return null;
  }
}

const ERROS: Record<string, CallError> = {
  codigo: { kind: "codigo", message: "O código de acesso não confere. Confira e tente de novo.", retryable: true },
  microfone: {
    kind: "microfone",
    message: "O microfone está bloqueado. Libere o microfone nas configurações do navegador e tente de novo.",
    retryable: true,
  },
  provedor: {
    kind: "provedor",
    message: "O Papai Noel não conseguiu responder agora. Tente de novo em instantes.",
    retryable: true,
  },
  rede: { kind: "rede", message: "Sem conexão com a internet. Confira o sinal e tente de novo.", retryable: true },
};

export type FakeCall = CallController & { __patch(p: Partial<CallState>): void };

export function createFakeCall(opts: CallOptions): FakeCall {
  const nomeCrianca = opts.cfg.crianca.nome;
  const nomePersonagem = opts.cfg.personagem.tipo === "foto" ? opts.cfg.personagem.nome : "Papai Noel";
  const lento = param("fakevoz") === "1";
  const ouvintes = new Set<(s: CallState) => void>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const log: string[] = [];
  let idItem = 0;
  let fim = false;
  let ouvindoDesde = 0;

  let state: CallState = {
    phase: "idle",
    mode: "pausado",
    startedAt: null,
    endedAt: null,
    muted: false,
    transcript: [],
    caption: "",
    pedidos: [],
    notas: [],
    error: null,
    reconnecting: false,
    greetingReady: false,
    deviceVoice: false,
    maxMinutos: 10,
    endReason: null,
  };

  const anota = (t: string) => log.push(`${new Date().toISOString().slice(11, 23)} ${t}`);
  const set = (p: Partial<CallState>) => {
    state = { ...state, ...p };
    for (const fn of [...ouvintes]) fn(state);
  };
  const depois = (ms: number, fn: () => void) => {
    const t = setTimeout(() => {
      timers.delete(t);
      if (!fim) fn();
    }, ms);
    timers.add(t);
  };
  const item = (role: TranscriptItem["role"], text: string): TranscriptItem => ({ id: ++idItem, role, text });
  const fala = (text: string) => set({ transcript: [...state.transcript, item("assistant", text)] });

  /** Fala do personagem: legenda + modo "falando" por um tempo proporcional ao texto. */
  function personagemFala(texto: string, aoFim?: () => void) {
    set({ mode: "falando", caption: texto });
    fala(texto);
    ouvindoDesde = Date.now();
    depois(Math.min(6000, 900 + texto.length * 55) * (lento ? 2 : 1), () => {
      set({ mode: "ouvindo", caption: "" });
      aoFim?.();
    });
  }

  const call: FakeCall = {
    getState: () => state,
    subscribe(fn) {
      ouvintes.add(fn);
      return () => ouvintes.delete(fn);
    },
    async prepare() {
      anota("prepare");
      set({ phase: "preparando", error: null });
      await new Promise<void>((ok) => depois(450, ok));
      const quer = param("fakeerr") ?? (opts.codigo === "errado" ? "codigo" : null);
      if (quer && quer !== "provedor" && ERROS[quer]) {
        const e = ERROS[quer];
        set({ phase: "idle", error: e });
        throw e;
      }
      set({ phase: "tocando", greetingReady: quer !== "provedor" });
      if (quer === "provedor") depois(700, () => set({ error: ERROS.provedor }));
    },
    startRinging() {
      anota("toque");
    },
    stopRinging() {
      anota("toque parou");
    },
    answer() {
      if (state.phase !== "tocando") return;
      anota("atendeu");
      set({ phase: "conectado", startedAt: Date.now(), mode: "pensando" });
      depois(500, () =>
        personagemFala(`Ho, ho, ho! Olá, ${nomeCrianca}! Que alegria falar com você. Como você está?`, () => {
          depois(2500, () => {
            set({ transcript: [...state.transcript, item("user", "Oi, tudo bem! Eu quero um dinossauro verde.")], mode: "pensando" });
            depois(1400, () => {
              set({ pedidos: [...state.pedidos, "dinossauro verde que ruge"] });
              personagemFala("Um dinossauro verde que ruge! Vou anotar no meu livro. E o que mais você me conta?");
            });
          });
        }),
      );
    },
    decline() {
      call.hangup("recusou");
    },
    hangup(reason: EndReason = "pais") {
      if (fim) return;
      fim = true;
      for (const t of timers) clearTimeout(t);
      timers.clear();
      anota(`desligou (${reason})`);
      set({ phase: "encerrada", mode: "pausado", caption: "", endedAt: Date.now(), endReason: reason });
    },
    setMuted(muted) {
      set({ muted });
    },
    sayNow(instrucao) {
      set({ transcript: [...state.transcript, item("pais", instrucao)], mode: "pensando" });
      depois(900, () => personagemFala(`Ho, ho, ho! Os duendes me contaram uma coisa: ${instrucao}.`));
    },
    addNote(instrucao) {
      set({ notas: [...state.notas, instrucao], transcript: [...state.transcript, item("pais", `(próxima resposta) ${instrucao}`)] });
    },
    askGoodbye() {
      set({ transcript: [...state.transcript, item("pais", "Despeça-se agora.")], mode: "pensando", phase: "encerrando" });
      depois(800, () =>
        personagemFala(`Foi muito bom falar com você, ${nomeCrianca}. Feliz Natal!`, () => depois(1200, () => call.hangup("personagem"))),
      );
    },
    typeForChild(texto) {
      set({ transcript: [...state.transcript, item("user", texto)], mode: "pensando" });
      depois(900, () => personagemFala("Ho, ho, ho! Que legal! E o que mais?"));
    },
    retry() {
      anota("tentar de novo");
      set({ error: null, greetingReady: true });
    },
    outputLevel() {
      if (state.mode !== "falando") return 0;
      const t = (Date.now() - ouvindoDesde) / 1000;
      return Math.max(0, 0.06 + 0.05 * Math.sin(t * 9) + 0.03 * Math.sin(t * 23));
    },
    deviceSpeaking: () => false,
    durationMs() {
      if (!state.startedAt) return 0;
      return (state.endedAt ?? Date.now()) - state.startedAt;
    },
    async fetchSummary() {
      await new Promise((ok) => setTimeout(ok, 700));
      if (param("fakeerr") === "resumo") throw new Error("Não foi possível preparar o resumo agora.");
      return `${nomeCrianca} conversou com ${nomePersonagem}, contou que está bem e pediu um dinossauro verde que ruge. Foi uma conversa alegre e tranquila.`;
    },
    log: () => [...log],
    __patch(p) {
      set(p);
    },
  };
  return call;
}

export function createFakeScene(): Scene & { calls: string[] } {
  const calls: string[] = [];
  let ativo = false;
  let mode: SceneMode = "idle";
  return {
    calls,
    setMode(m) {
      mode = m;
      calls.push(`mode:${m}`);
    },
    wave() {
      calls.push("wave");
    },
    setLevelSource() {
      calls.push("level");
    },
    setSimulatedTalk(on) {
      calls.push(`sim:${on}`);
    },
    setActive(on) {
      ativo = on;
    },
    layersReady: () => (ativo || mode ? 13 : 13),
    layersTotal: () => 13,
    rasterMs: () => 42,
    measureFps: async (ms) => {
      await new Promise((ok) => setTimeout(ok, Math.min(ms, 600)));
      return { fps: 59, p95: 18, drawMs: 1.2 };
    },
    mouthOpen: () => 0,
    destroy() {},
  };
}

export type DiagFake = { st: "ok" | "warn" | "fail"; info: string };
export async function diagFake(info: string, st: DiagFake["st"] = "ok", ms = 450): Promise<DiagFake> {
  await new Promise((ok) => setTimeout(ok, ms));
  return { st, info };
}
