// Controlador da ligação (navegador). A conversa (detecção de fala, interrupção, voz) é da OpenAI Realtime;
// aqui: microfone, conexão, toque, atender, eventos → estado da tela, ferramentas, painel dos pais,
// tempo máximo, reconexão e desligar. Dependências injetáveis (testes em tests/unit/call-controller).
import type { Fala, ResumoPedido, SessaoPedido, SessaoResposta } from "@/lib/types";
import type { CallController, CallError, CallErrorKind, CallOptions, CallState, EndReason, TranscriptItem } from "./api";
import type { AudioOut } from "./audio-out";
import { ApiError, MSG_REDE, type RealtimeLink, type ServerEvent } from "./link";
import {
  VOLTOU,
  atendeu,
  cancelar,
  instrucaoAgora,
  instrucaoDepois,
  itemCrianca,
  itemSistema,
  legendaDe,
  lerDesfecho,
  limparSaida,
  pedidoDespedida,
  responder,
  resultadoFerramenta,
} from "./protocol";
import { RING_GAP_MS, RING_MS, blip, ringOnce } from "./sounds";
import type { CallEnv } from "./wakelock";

export type Clock = {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
};

export type Conexao = { link: RealtimeLink; resposta: SessaoResposta };

export type CallDeps = {
  /** Chamado de forma SÍNCRONA no começo de prepare() (gesto do usuário). */
  createAudio(): AudioOut;
  getMic(): Promise<MediaStream>;
  /** POST /api/sessao com a oferta SDP + WebRTC (ou o simulador). Rejeita com ApiError. */
  connect(pedido: Omit<SessaoPedido, "sdp">, mic: MediaStream, audio: AudioOut): Promise<Conexao>;
  summary(pedido: ResumoPedido): Promise<string>;
  clock: Clock;
  env: CallEnv;
};

// ---- Tempos ----
export const ANSWER_DELAY_MS = 350; // deixa o "blip" de atender soar antes da saudação
export const CLOSE_DELAY_MS = 1600; // aceno depois da despedida
export const HARD_STOP_EXTRA_MS = 30_000; // corte de segurança depois do tempo máximo
export const RECONNECT_DELAY_MS = 1500;
/** Sem resposta depois que a criança parou de falar: volta a "ouvindo" (o modelo achou que ela não terminou). */
export const AGUARDO_MAX_MS = 9000;
const LOG_MAX = 400;
const NIVEL_MIN = 0.004;
/** Viva-voz: o microfone reabre um instante depois da fala, para não ouvir o fim do próprio som. */
export const ECO_MS = 400;

const nomeDe = (o: CallOptions) => (o.cfg.personagem.tipo === "foto" ? o.cfg.personagem.nome : "O Papai Noel");
const hora = (ms: number) => new Date(ms).toISOString().slice(11, 23);
const seg = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

function initialState(): CallState {
  return {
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
    maxMinutos: 10,
    endReason: null,
    simulado: false,
  };
}

type Resp = { id: string; trId: number | null; texto: string; despedida: boolean };
/** Quantas vezes, no fim do tempo, pedimos a despedida de novo (se a criança cortou ou o modelo seguiu conversando). */
const DESPEDIDAS_MAX = 3;

export function createCallController(opts: CallOptions, deps: CallDeps): CallController {
  const { clock, env } = deps;
  const personagem = opts.cfg.personagem.tipo === "foto" ? opts.cfg.personagem.nome : null;
  const listeners = new Set<(s: CallState) => void>();
  const lines: string[] = [];
  let st: CallState = initialState();
  let trSeq = 0;

  // ---- estado interno ----
  let closed = false;
  let audio: AudioOut | null = null;
  let mic: MediaStream | null = null;
  let link: RealtimeLink | null = null;
  let geracao = 0; // ignora eventos de uma conexão antiga (depois de reconectar)
  let token = "";
  let maxMs = 10 * 60_000;
  let prepareP: Promise<void> | null = null;
  let answered = false;
  let wantAnswer = false;
  let wantRing = false;
  let ringing = false;
  let reconectando = false;
  // conversa
  let resp: Resp | null = null; // resposta atual (ou a última, para marcar a parte não ouvida)
  let responding = false; // entre response.created e response.done
  let audible = false; // o áudio do personagem está saindo (output_audio_buffer.started → stopped)
  let ecoT: unknown = null; // viva-voz: rabicho do som depois da fala
  let saudando = false; // viva-voz: o microfone só abre depois da saudação (senão a fala sai cortada ao meio)
  let crianca = false; // a criança está falando (VAD da OpenAI)
  let aguardando = false; // pedimos (ou a criança terminou) e a resposta ainda não começou
  let pendingEnd = false; // encerrar_ligacao: fecha quando a fala terminar
  let despedidaPendente = false; // tempo acabando: pede a despedida quando ele terminar de falar
  let tempoEsgotado = false; // passou do aviso de tempo: toda resposta que não for despedida leva a pedir de novo
  let despedidaPedida = false; // a próxima resposta é a despedida que pedimos
  let despedidas = 0;
  let falhas = 0;
  const userItems = new Map<string, number>(); // item_id da OpenAI → id na transcrição
  let falandoDesde = 0;
  let saidaAnotada: string | null = null;
  let ultimoNivel = 0;
  // temporizadores e recursos
  const timers = new Set<unknown>();
  let ringT: unknown = null;
  let aguardoT: unknown = null;
  let releaseWake: (() => void) | null = null;
  let unsubVis: (() => void) | null = null;

  // ---- utilidades ----
  function log(s: string) {
    lines.push(`${hora(clock.now())} ${s}`);
    if (lines.length > LOG_MAX) lines.splice(0, lines.length - LOG_MAX);
  }
  function later(ms: number, fn: () => void): unknown {
    const id = clock.setTimeout(() => {
      timers.delete(id);
      if (!closed) fn();
    }, ms);
    timers.add(id);
    return id;
  }
  function cancelTimer(id: unknown) {
    if (id == null) return;
    clock.clearTimeout(id);
    timers.delete(id);
  }
  function emit() {
    const snap = st;
    for (const fn of listeners) {
      try {
        fn(snap);
      } catch {
        /* uma tela com erro não derruba a ligação */
      }
    }
  }
  function computeMode(): CallState["mode"] {
    if (st.phase !== "conectado" && st.phase !== "encerrando") return "pausado";
    if (st.error || st.reconnecting) return "pausado";
    if (audible) return "falando";
    if (crianca) return "ouvindo";
    if (responding || aguardando) return "pensando";
    return "ouvindo";
  }
  function update(p: Partial<CallState> = {}) {
    st = { ...st, ...p };
    st.mode = computeMode();
    emit();
  }
  function addTr(role: TranscriptItem["role"], text: string): number {
    const id = ++trSeq;
    st = { ...st, transcript: [...st.transcript, { id, role, text }] };
    return id;
  }
  function editTr(id: number, fn: (i: TranscriptItem) => TranscriptItem) {
    st = { ...st, transcript: st.transcript.map((i) => (i.id === id ? fn(i) : i)) };
  }
  function removeTr(id: number) {
    st = { ...st, transcript: st.transcript.filter((i) => i.id !== id) };
  }
  const send = (ev: Parameters<RealtimeLink["send"]>[0]) => {
    try {
      link?.send(ev);
    } catch {
      /* canal fechando: a reconexão cuida */
    }
  };
  function setMicEnabled(on: boolean) {
    for (const t of mic?.getAudioTracks() ?? []) t.enabled = on;
  }
  const micAberto = () => answered && !st.muted && st.phase === "conectado" && !!link && !(opts.vivaVoz && (saudando || audible || ecoT != null));

  /** Viva-voz: sem cancelamento de eco, o microfone só abre quando o personagem está calado. */
  function fecharEco() {
    cancelTimer(ecoT);
    ecoT = null;
    if (opts.vivaVoz) setMicEnabled(micAberto());
  }
  function abrirDepoisDoEco() {
    if (!opts.vivaVoz) return;
    cancelTimer(ecoT);
    ecoT = later(ECO_MS, () => {
      ecoT = null;
      saudando = false;
      setMicEnabled(micAberto());
    });
    setMicEnabled(false);
  }

  function esperar() {
    aguardando = true;
    cancelTimer(aguardoT);
    aguardoT = later(AGUARDO_MAX_MS, () => {
      aguardando = false;
      update();
    });
  }

  // ---- erros ----
  const err = (kind: CallErrorKind, message: string, retryable: boolean): CallError => ({ kind, message, retryable });
  function erroDeApi(e: unknown, inicial: boolean): CallError {
    if (e instanceof ApiError) {
      if (e.status === 0) return err("rede", e.message || MSG_REDE, true);
      if (e.status === 401) return inicial ? err("codigo", e.message, true) : err("limite", e.message, false);
      if (e.status === 429) return err("limite", e.message, true);
      if (e.status === 500) return err("config", e.message, false);
      return err("provedor", e.message || `${nomeDe(opts)} não conseguiu atender agora. Tente de novo em instantes.`, true);
    }
    return err("provedor", `${nomeDe(opts)} não conseguiu atender agora. Tente de novo em instantes.`, true);
  }
  function erroDeMic(e: unknown): CallError {
    const name = (e as { name?: string } | null)?.name ?? "";
    if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError")
      return err("microfone", "O microfone está bloqueado. Libere o microfone para este site (no cadeado ao lado do endereço) e tente de novo.", true);
    return err("microfone", "Não encontrei um microfone neste aparelho. Confira e tente de novo.", true);
  }

  // ---- toque ----
  function ringStep() {
    if (!ringing || closed) return;
    const ctx = audio?.ctx;
    if (ctx) ringOnce(ctx);
    env.vibrate([300, 200, 300]);
    ringT = later(RING_MS + RING_GAP_MS, ringStep);
  }
  function startRingNow() {
    if (ringing || closed || answered) return;
    ringing = true;
    if (st.phase === "idle" || st.phase === "preparando") update({ phase: "tocando" });
    ringStep();
  }

  // ---- conexão ----
  function adopt(c: Conexao) {
    const g = ++geracao;
    link = c.link;
    token = c.resposta.token;
    maxMs = Math.round(c.resposta.maxMinutos * 60_000);
    c.link.onEvent((ev) => {
      if (g === geracao && !closed) onEvent(ev);
    });
    c.link.onStatus(() => {
      if (g === geracao && !closed) caiu();
    });
    audio?.attach(c.link.audio);
  }

  async function doPrepare(): Promise<void> {
    const t0 = clock.now();
    if (!env.supported()) {
      const e = err("suporte", "Este navegador não consegue fazer a ligação. Use o Chrome no Android ou o Safari no iPhone, atualizados.", false);
      update({ error: e });
      throw e;
    }
    audio = deps.createAudio(); // síncrono, ainda dentro do toque
    if (st.phase === "idle") update({ phase: "preparando" });
    try {
      mic = await deps.getMic();
    } catch (e) {
      const ce = erroDeMic(e);
      log("microfone recusado");
      update({ error: ce });
      throw ce;
    }
    if (closed) return void mic.getTracks().forEach((t) => t.stop());
    setMicEnabled(false); // mudo até atender: o toque não pode virar "fala"
    log(`microfone aberto em ${seg(clock.now() - t0)}`);
    if (wantRing) startRingNow();
    let c: Conexao;
    try {
      c = await deps.connect({ codigo: opts.codigo, cfg: opts.cfg, voz: opts.voz }, mic, audio);
    } catch (e) {
      const ce = erroDeApi(e, true);
      log(`sessão recusada (${e instanceof ApiError ? e.status : "?"})`);
      update({ error: ce });
      throw ce;
    }
    if (closed) return void c.link.close();
    adopt(c);
    log(`conectado à ${c.resposta.simulado ? "simulação" : c.resposta.modelo} em ${seg(clock.now() - t0)}`);
    update({ greetingReady: true, maxMinutos: c.resposta.maxMinutos, simulado: c.resposta.simulado });
    if (wantAnswer) cumprimentar();
  }

  function cumprimentar() {
    if (closed || !link) return;
    wantAnswer = false;
    saudando = true;
    // se a saudação não tocar, o microfone abre assim mesmo
    later(AGUARDO_MAX_MS, () => {
      if (!saudando) return;
      saudando = false;
      setMicEnabled(micAberto());
    });
    setMicEnabled(micAberto());
    send(itemSistema(atendeu(personagem)));
    send(responder());
    esperar();
    log("saudação pedida");
    update();
  }

  function caiu() {
    if (closed || st.phase === "encerrando") return;
    log("a conexão caiu: tentando de novo");
    reconectar(RECONNECT_DELAY_MS);
  }

  function reconectar(delay: number) {
    if (reconectando || closed || !mic || !audio || !token) return;
    reconectando = true;
    geracao++;
    try {
      link?.close();
    } catch {
      /* já fechado */
    }
    link = null;
    audible = false;
    cancelTimer(ecoT);
    ecoT = null;
    responding = false;
    aguardando = false;
    update({ reconnecting: true, caption: "", error: null });
    later(delay, async () => {
      try {
        const c = await deps.connect({ token, cfg: opts.cfg, voz: opts.voz, historico: falas(), notas: st.notas }, mic!, audio!);
        if (closed) return void c.link.close();
        adopt(c);
        log("reconectado");
        reconectando = false;
        update({ reconnecting: false, greetingReady: true });
        if (answered && st.phase === "conectado") {
          setMicEnabled(micAberto());
          send(itemSistema(VOLTOU));
          send(responder());
          esperar();
          update();
        }
      } catch (e) {
        reconectando = false;
        log(`reconexão falhou (${e instanceof ApiError ? e.status : "?"})`);
        update({ reconnecting: false, error: erroDeApi(e, false) });
      }
    });
  }

  // ---- eventos da OpenAI ----
  function upsertFala() {
    if (!resp) return;
    const texto = resp.texto.trim();
    if (!texto) return;
    if (resp.trId == null) resp.trId = addTr("assistant", texto);
    else editTr(resp.trId, (i) => ({ ...i, text: texto }));
  }
  function marcarNaoOuvida() {
    if (resp?.trId != null) editTr(resp.trId, (i) => ({ ...i, unheard: true }));
  }

  function onEvent(ev: ServerEvent) {
    switch (ev.type) {
      case "session.created":
        log("sessão aberta");
        break;
      case "input_audio_buffer.speech_started":
        crianca = true;
        if (audible && opts.voz.interromper) log("interrompido pela criança");
        update();
        break;
      case "input_audio_buffer.speech_stopped":
        crianca = false;
        esperar();
        update();
        break;
      case "input_audio_buffer.committed": {
        const itemId = String(ev.item_id ?? "");
        if (itemId && !userItems.has(itemId)) {
          userItems.set(itemId, addTr("user", "…"));
          update();
        }
        break;
      }
      case "conversation.item.input_audio_transcription.completed": {
        const itemId = String(ev.item_id ?? "");
        const texto = String(ev.transcript ?? "").trim();
        const id = userItems.get(itemId);
        if (id == null) {
          if (texto) addTr("user", texto);
        } else if (texto) editTr(id, (i) => ({ ...i, text: texto }));
        else removeTr(id);
        update();
        break;
      }
      case "conversation.item.input_audio_transcription.failed": {
        const id = userItems.get(String(ev.item_id ?? ""));
        if (id != null) editTr(id, (i) => ({ ...i, text: "(não deu para transcrever)" }));
        update();
        break;
      }
      case "response.created": {
        const r = (ev.response ?? {}) as { id?: string };
        responding = true;
        aguardando = false;
        cancelTimer(aguardoT);
        resp = { id: r.id ?? "", trId: null, texto: "", despedida: despedidaPedida };
        despedidaPedida = false;
        update();
        break;
      }
      case "response.output_audio_transcript.delta":
        if (resp) {
          resp.texto += String(ev.delta ?? "");
          upsertFala();
          update(audible ? { caption: legendaDe(resp.texto) } : {});
        }
        break;
      case "response.output_audio_transcript.done":
        if (resp && typeof ev.transcript === "string") {
          resp.texto = ev.transcript;
          upsertFala();
          update(audible ? { caption: legendaDe(resp.texto) } : {});
        }
        break;
      case "output_audio_buffer.started":
        audible = true;
        fecharEco();
        audio?.speaking(true);
        falandoDesde = clock.now();
        update({ caption: legendaDe(resp?.texto ?? "") });
        break;
      case "output_audio_buffer.stopped":
        audible = false;
        audio?.speaking(false);
        abrirDepoisDoEco();
        anotarSaida();
        update({ caption: "" });
        depoisDeFalar(true);
        break;
      case "output_audio_buffer.cleared":
        audible = false;
        audio?.speaking(false);
        abrirDepoisDoEco();
        marcarNaoOuvida();
        update({ caption: "" });
        depoisDeFalar(false);
        break;
      case "response.done":
        responding = false;
        respostaFeita(ev);
        break;
      case "error": {
        const e = (ev.error ?? {}) as { code?: string; type?: string };
        log(`aviso da OpenAI: ${e.code ?? e.type ?? "erro"}`);
        break;
      }
      default:
        break;
    }
  }

  /** Registro técnico: por onde o som sai (muda se o Web Audio não receber o som neste aparelho). */
  function anotarSaida() {
    const agora = audio?.saida() ?? null;
    if (agora && agora !== saidaAnotada) {
      saidaAnotada = agora;
      log(agora === "alto-falante" ? "som pelo alto-falante (Web Audio)" : "som pelo elemento de áudio (o Web Audio não recebeu o som)");
    }
  }

  function respostaFeita(ev: ServerEvent) {
    const d = lerDesfecho(ev);
    if (d.status === "failed") {
      falhas++;
      log(`resposta falhou${d.motivo ? `: ${d.motivo}` : ""}`);
      if (falhas >= 2) {
        update({ error: err("provedor", `${nomeDe(opts)} não conseguiu responder agora.`, true) });
        return;
      }
      send(responder());
      esperar();
      update();
      return;
    }
    falhas = 0;
    if (d.status === "cancelled") {
      marcarNaoOuvida();
      log(`resposta cortada${d.motivo ? ` (${d.motivo})` : ""}`);
    } else if (d.status === "incomplete") log(`resposta incompleta${d.motivo ? ` (${d.motivo})` : ""}`);

    for (const f of d.ferramentas) {
      if (f.name === "anotar_pedido") {
        if (!st.pedidos.includes(f.descricao)) st = { ...st, pedidos: [...st.pedidos, f.descricao] };
        send(resultadoFerramenta(f.callId, { anotado: true }));
        log("anotar_pedido");
      } else {
        pendingEnd = true;
        log("encerrar_ligacao");
      }
    }
    for (const id of d.outrasChamadas) send(resultadoFerramenta(id, { erro: "ferramenta indisponível" }));

    const eraDespedida = resp?.despedida ?? false;
    if (!pendingEnd && eraDespedida && d.status === "completed" && d.falou) {
      // despediu-se mas esqueceu de chamar encerrar_ligacao: encerra assim mesmo, depois da fala
      pendingEnd = true;
      log("despedida sem encerrar_ligacao: encerrando");
    } else if (!pendingEnd && tempoEsgotado && (d.status === "completed" || eraDespedida) && despedidas < DESPEDIDAS_MAX) {
      // o tempo acabou e ele seguiu conversando (ou a criança cortou a despedida): pede de novo quando puder
      despedidaPendente = true;
    }

    if (pendingEnd) {
      // a fala de despedida já foi gerada; fecha quando o áudio terminar (ou logo, se não houve áudio)
      later(500, () => !audible && beginClosing());
    } else if (!d.falou && (d.ferramentas.length || d.outrasChamadas.length) && d.status === "completed") {
      // chamou uma ferramenta sem falar nada: deixa o personagem continuar a conversa
      send(responder());
      esperar();
    }
    update();
  }

  /** `natural`: a fala terminou sozinha (não foi cortada pela criança, que pode estar falando agora). */
  function depoisDeFalar(natural: boolean) {
    if (pendingEnd) return beginClosing();
    if (natural && despedidaPendente && !responding && !crianca) {
      despedidaPendente = false;
      pedirDespedida();
    }
  }
  function pedirDespedida() {
    despedidas++;
    pedirAgora(pedidoDespedida(personagem));
    despedidaPedida = true;
  }

  // ---- painel dos pais ----
  function interromperFala(por: string) {
    if (!audible && !responding) return;
    send(cancelar());
    send(limparSaida());
    marcarNaoOuvida();
    log(`interrompido ${por}`);
  }
  function pedirAgora(instrucao: string) {
    interromperFala("pelos pais");
    send(itemSistema(instrucaoAgora(instrucao)));
    send(responder());
    esperar();
    update();
  }
  const limpar = (t: string) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
  const conversando = () => !closed && !!link && answered && st.phase === "conectado";

  // ---- tempo ----
  function agendarTempo() {
    const aviso = maxMs - Math.min(60_000, maxMs / 2);
    later(aviso, () => {
      if (pendingEnd || st.phase !== "conectado") return;
      log("tempo acabando: pedindo a despedida");
      st = { ...st, transcript: [...st.transcript, { id: ++trSeq, role: "aviso", text: "Tempo acabando: pedi para se despedir." }] };
      tempoEsgotado = true;
      if (audible || responding || crianca) despedidaPendente = true;
      else pedirDespedida();
      update();
    });
    later(maxMs + HARD_STOP_EXTRA_MS, () => hangup("tempo"));
  }

  function acquireWake() {
    void env.wakeLock().then((rel) => {
      if (closed) rel?.();
      else {
        releaseWake?.();
        releaseWake = rel;
      }
    });
  }

  function beginClosing() {
    if (closed || st.phase !== "conectado") return;
    setMicEnabled(false);
    update({ phase: "encerrando", caption: "" });
    later(CLOSE_DELAY_MS, () => hangup("personagem"));
  }

  function falas(): Fala[] {
    return st.transcript
      .filter((t) => t.role !== "aviso" && t.text && t.text !== "…")
      .map((t) => ({ role: t.role as Fala["role"], content: t.text.slice(0, 1500) }))
      .slice(-80);
  }

  function hangup(reason: EndReason = "crianca") {
    if (closed) return;
    closed = true;
    log(`desligou (${reason})`);
    ringing = false;
    for (const id of timers) clock.clearTimeout(id);
    timers.clear();
    try {
      link?.close();
    } catch {
      /* já fechado */
    }
    link = null;
    for (const t of mic?.getTracks() ?? []) t.stop();
    audio?.close();
    releaseWake?.();
    releaseWake = null;
    unsubVis?.();
    audible = false;
    update({ phase: "encerrada", endedAt: clock.now(), endReason: reason, caption: "", reconnecting: false });
  }

  unsubVis = env.onVisibility((visivel) => {
    if (visivel && answered && !closed) acquireWake();
  });

  return {
    getState: () => st,
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    prepare() {
      if (!prepareP) prepareP = doPrepare();
      return prepareP;
    },
    startRinging() {
      wantRing = true;
      if (mic) startRingNow();
      else if (st.phase === "idle" || st.phase === "preparando") update({ phase: "tocando" });
    },
    stopRinging() {
      wantRing = false;
      ringing = false;
      cancelTimer(ringT);
    },
    answer() {
      if (closed || answered) return;
      answered = true;
      wantRing = false;
      ringing = false;
      cancelTimer(ringT);
      audio?.unlock();
      if (audio?.ctx) blip(audio.ctx, true);
      update({ phase: "conectado", startedAt: clock.now() });
      acquireWake();
      agendarTempo();
      esperar();
      if (link) later(ANSWER_DELAY_MS, cumprimentar);
      else wantAnswer = true;
      update();
    },
    decline() {
      log("recusou");
      hangup("recusou");
    },
    hangup,
    setMuted(muted) {
      update({ muted });
      setMicEnabled(micAberto());
    },
    switchOutput() {
      if (closed || !audio) return;
      audio.trocar();
      log("saída de som trocada à mão");
      anotarSaida();
    },
    sayNow(instrucao) {
      const t = limpar(instrucao);
      if (!t || !conversando()) return;
      addTr("pais", t);
      pedirAgora(t);
    },
    addNote(instrucao) {
      const t = limpar(instrucao);
      if (!t || closed) return;
      st = { ...st, notas: [...st.notas, t].slice(-10) };
      addTr("pais", `Próximas respostas: ${t}`);
      send(itemSistema(instrucaoDepois(t)));
      update();
    },
    askGoodbye() {
      if (!conversando()) return;
      addTr("pais", "Pedir para se despedir");
      pedirDespedida();
    },
    typeForChild(texto) {
      const t = limpar(texto);
      if (!t || !conversando()) return;
      addTr("user", t);
      interromperFala("pelo texto dos pais");
      send(itemCrianca(t));
      send(responder());
      esperar();
      update();
    },
    retry() {
      if (closed) return;
      if (!link) return reconectar(0);
      falhas = 0;
      update({ error: null });
      send(responder());
      esperar();
      update();
    },
    outputLevel() {
      const l = audio?.level() ?? 0;
      if (l > NIVEL_MIN) ultimoNivel = clock.now();
      return l;
    },
    simulatedTalk() {
      const now = clock.now();
      return audible && now - falandoDesde > 700 && now - ultimoNivel > 700;
    },
    durationMs() {
      if (!st.startedAt) return 0;
      return (st.endedAt ?? clock.now()) - st.startedAt;
    },
    async fetchSummary() {
      if (!token) throw new Error("A ligação não chegou a começar.");
      try {
        return await deps.summary({ token, cfg: opts.cfg, messages: falas(), pedidos: st.pedidos });
      } catch (e) {
        throw new Error(e instanceof ApiError && e.message ? e.message : "Não consegui preparar o resumo agora.");
      }
    },
    log: () => lines.slice(),
  };
}
