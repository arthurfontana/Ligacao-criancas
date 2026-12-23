// Saída de áudio do personagem.
//
// O som sai pelo AudioContext (Web Audio), como na v1: no celular, a faixa do WebRTC tocada direto num
// <audio> é tratada como "ligação telefônica" e vai para o alto-falante de ouvido (baixinho, volume de
// chamada). Pelo Web Audio ela vai para o alto-falante de verdade, no volume de mídia.
// O <audio> continua ligado à faixa, MUDO: no Chrome, a faixa remota só "anda" no Web Audio se estiver
// presa a um elemento de mídia. Se num aparelho o Web Audio não receber o som (alguns iPhones antigos),
// a saída troca sozinha para o <audio> (ver `speaking`).
// Um AnalyserNode mede o volume a cada quadro para a boca do desenho. O mesmo AudioContext toca o toque
// do telefone e os "blips".

export type Saida = "alto-falante" | "elemento";

export interface AudioOut {
  readonly ctx: AudioContext | null;
  /** Começa a tocar e medir esta faixa (troca a anterior, na reconexão). */
  attach(stream: MediaStream): void;
  /**
   * Chamar num gesto do usuário (Atender). Abre um AudioContext NOVO: o primeiro nasce antes do microfone e, em
   * alguns celulares, fica preso à saída antiga (ou suspenso) quando o microfone abre, e a voz não sai.
   */
  unlock(): void;
  /** O personagem começou/parou de falar (eventos da OpenAI): vigia se o som está mesmo saindo. */
  speaking(on: boolean): void;
  /** Por onde o som está saindo agora. */
  saida(): Saida;
  /** Troca a saída à mão (botão de som da chamada; chamar num gesto): há aparelhos em que o som "toca" e ninguém ouve. */
  trocar(): Saida;
  /** Volume RMS (0..1) agora. */
  level(): number;
  close(): void;
}

type AudioSessionNav = Navigator & { audioSession?: { type: string } };

/** Fala sem nenhum som no Web Audio por este tempo → troca para o <audio>. */
export const SILENCIO_SUSPEITO_MS = 1500;
const NIVEL_SILENCIO = 0.0005;
const PASSO_MS = 100;

/** Ganho da voz antes do limitador (o compressor segura os picos, para soar alto sem estourar). */
export const GANHO_VOZ = 3;

/** Criar de forma SÍNCRONA dentro do toque do usuário (senão o celular não libera o áudio). */
export function createAudioOut({ vivaVoz = true }: { vivaVoz?: boolean } = {}): AudioOut {
  let ctx: AudioContext | null = null;
  const antigos: AudioContext[] = [];
  let fechado = false;
  try {
    // iPhone: forçar "play-and-record" pode mandar o som para o fone de ouvido; no viva-voz o sistema decide
    const nav = navigator as AudioSessionNav;
    if (nav.audioSession) nav.audioSession.type = vivaVoz ? "auto" : "play-and-record";
  } catch {
    /* sem audioSession */
  }
  const retomar = () => {
    if (!fechado && ctx && ctx.state !== "running") void ctx.resume().catch(() => {});
  };
  function novoContexto(): AudioContext | null {
    try {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      const c = Ctor ? new Ctor() : null;
      // o iPhone suspende ("interrupted") quando o microfone abre ou chega uma notificação: retoma sozinho
      c?.addEventListener?.("statechange", () => c === ctx && retomar());
      void c?.resume().catch(() => {});
      return c;
    } catch {
      return null;
    }
  }
  ctx = novoContexto();
  const el = typeof Audio !== "undefined" ? new Audio() : null;
  if (el) {
    el.autoplay = true;
    el.setAttribute("playsinline", "");
  }
  let saida: Saida = ctx ? "alto-falante" : "elemento";
  let analyser: AnalyserNode | null = null;
  let src: MediaStreamAudioSourceNode | null = null;
  let ganho: GainNode | null = null;
  let fim: AudioNode | null = null; // último nó antes do alto-falante
  let vigia: ReturnType<typeof setInterval> | null = null;
  let faixa: MediaStream | null = null;
  let mudoMs = 0; // silêncio somado entre falas curtas; zera quando o som chega
  let ouviu = false; // a voz já chegou a este AudioContext: silêncio agora é só pausa da fala
  let trocouAMao = false;
  const buf = new Float32Array(1024);

  const play = () => void el?.play().catch(() => {});
  /** Qualquer toque na tela é uma chance de liberar o som que o navegador bloqueou. */
  const aoTocar = () => {
    retomar();
    if (el?.srcObject && el.paused) play();
  };
  if (typeof document !== "undefined") document.addEventListener("pointerdown", aoTocar, true);
  const aplicarSaida = () => {
    if (el) el.muted = saida === "alto-falante";
  };

  function medir(): number {
    // contexto parado: o AnalyserNode repete o último quadro, que não é som de verdade
    if (!analyser || ctx?.state !== "running") return 0;
    try {
      analyser.getFloatTimeDomainData(buf);
    } catch {
      return 0;
    }
    let s = 0;
    for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / buf.length);
  }

  function pararVigia() {
    if (vigia) clearInterval(vigia);
    vigia = null;
  }

  /** Liga a faixa ao AudioContext atual. false = o Web Audio não aceitou. */
  function ligarFaixa(): boolean {
    ouviu = false;
    if (!faixa || !ctx) return true;
    try {
      src?.disconnect();
      ganho?.disconnect();
      fim?.disconnect();
      analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      src = ctx.createMediaStreamSource(faixa);
      src.connect(analyser);
      ganho = ctx.createGain();
      src.connect(ganho);
      fim = ganho;
      if (vivaVoz) {
        // a voz da OpenAI chega baixa: amplifica e limita os picos (o medidor da boca continua no som original)
        ganho.gain.value = GANHO_VOZ;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -10;
        comp.knee.value = 6;
        comp.ratio.value = 20;
        comp.attack.value = 0.002;
        comp.release.value = 0.2;
        ganho.connect(comp);
        fim = comp;
      }
      if (saida === "alto-falante") fim.connect(ctx.destination);
      return true;
    } catch {
      analyser = null;
      return false;
    }
  }

  function usarAltoFalante() {
    if (!ctx || !fim) return;
    saida = "alto-falante";
    mudoMs = 0;
    retomar();
    try {
      fim.connect(ctx.destination);
    } catch {
      /* contexto fechado */
    }
    aplicarSaida();
  }

  /** O Web Audio não está recebendo o som: toca pelo <audio> (pode sair mais baixo, mas sai). */
  function usarElemento() {
    if (saida === "elemento" || !el) return;
    saida = "elemento";
    try {
      fim?.disconnect();
    } catch {
      /* já desligado */
    }
    aplicarSaida();
    // sem um toque, o navegador pode recusar o <audio> com som: volta ao Web Audio em vez de ficar mudo nos dois
    el.play().catch((e: unknown) => {
      if (!fechado && saida === "elemento" && (e as { name?: string } | null)?.name === "NotAllowedError") usarAltoFalante();
    });
  }

  return {
    get ctx() {
      return ctx;
    },
    attach(stream) {
      faixa = stream;
      mudoMs = 0;
      aplicarSaida();
      if (el) {
        el.srcObject = stream;
        play();
      }
      if (!ligarFaixa()) usarElemento();
    },
    unlock() {
      const novo = novoContexto();
      if (novo) {
        // o antigo só fecha no fim: o toque do telefone (e o simulador) ainda podem estar nele
        if (ctx) antigos.push(ctx);
        ctx = novo;
        if (!ligarFaixa()) usarElemento();
      } else retomar();
      play();
    },
    speaking(on) {
      pararVigia();
      if (!on || saida !== "alto-falante" || trocouAMao) return;
      retomar();
      vigia = setInterval(() => {
        // vigia a fala inteira: o contexto pode ser suspenso no meio dela
        if (medir() > NIVEL_SILENCIO) ouviu = true;
        if (ouviu && ctx?.state === "running") {
          mudoMs = 0;
          return;
        }
        retomar();
        mudoMs += PASSO_MS;
        if (mudoMs >= SILENCIO_SUSPEITO_MS) {
          pararVigia();
          usarElemento();
        }
      }, PASSO_MS);
    },
    saida: () => saida,
    trocar() {
      trocouAMao = true;
      pararVigia();
      if (saida === "alto-falante") usarElemento();
      else usarAltoFalante();
      return saida;
    },
    level: medir,
    close() {
      fechado = true;
      pararVigia();
      if (typeof document !== "undefined") document.removeEventListener("pointerdown", aoTocar, true);
      try {
        src?.disconnect();
        ganho?.disconnect();
        fim?.disconnect();
      } catch {
        /* já desligado */
      }
      if (el) {
        el.pause();
        el.srcObject = null;
      }
      analyser = null;
      for (const c of [...antigos, ctx]) void c?.close().catch(() => {});
    },
  };
}

/** Navegador com o que a ligação precisa? */
export function liveSupported(): boolean {
  try {
    return (
      typeof window !== "undefined" &&
      typeof RTCPeerConnection !== "undefined" &&
      !!navigator.mediaDevices?.getUserMedia &&
      !!(window.AudioContext ?? (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext)
    );
  } catch {
    return false;
  }
}

/** Microfone com cancelamento de eco (o alto-falante não pode "interromper" o personagem). */
export const AUDIO_CONSTRAINTS: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
/**
 * Viva-voz: o processamento de "ligação" faz o celular abaixar o som (ou usar o fone de ouvido). Sem ele o som
 * sai como mídia; o eco é evitado fechando o microfone enquanto o personagem fala (ver controller.ts).
 */
export const AUDIO_VIVA_VOZ: MediaTrackConstraints = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 };
