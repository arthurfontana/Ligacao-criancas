// Simulador da OpenAI Realtime no navegador (LIVE_MOCK=1, nunca em produção): usado nos testes E2E e para
// ver o app sem chave. Imita os eventos do canal "oai-events" (VAD, transcrição, resposta, áudio, ferramentas)
// e gera uma "voz" sintética numa faixa de áudio de verdade, para a boca e o AnalyserNode funcionarem.
import type { ConversaCfg } from "@/lib/types";
import { FERRAMENTA_ENCERRAR, FERRAMENTA_PEDIDO, MARCA_PAIS } from "@/lib/types";
import type { ClientEvent, LinkStatus, RealtimeLink, ServerEvent } from "./link";

export type MockOpts = {
  cfg: ConversaCfg;
  /** A criança pode interromper (interrupt_response). */
  interromper?: boolean;
  /** "Testar voz": a frase fixa. */
  frase?: string;
};

/** O que o microfone falso "diz", em ordem (a fala gravada dos testes repete em laço). */
export const FRASES_CRIANCA = ["Oi Papai Noel!", "Eu quero um dinossauro verde que ruge.", "Eu comi toda a salada hoje.", "Tchau Papai Noel!"];

type Ferr = { name: string; args: Record<string, unknown> };

declare global {
  interface Window {
    /** Gancho dos testes E2E: simula a conexão caindo. */
    __mockRealtime?: { derrubar(): void };
  }
}

export function createMockLink(ctx: AudioContext, mic: MediaStream | null, o: MockOpts): RealtimeLink {
  const dest = ctx.createMediaStreamDestination();
  const ouvintes = new Set<(ev: ServerEvent) => void>();
  const status = new Set<(s: LinkStatus) => void>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const nome = o.cfg.crianca.nome || "amiguinho";
  const foto = o.cfg.personagem.tipo === "foto" ? o.cfg.personagem.nome : null;
  const itens: { role: string; text: string }[] = [];
  let fechado = false;
  let seq = 0;
  let turnos = 0;
  let atual: { id: string; feita: boolean; tocando: boolean; parar: () => void; timers: Set<ReturnType<typeof setTimeout>> } | null = null;

  const depois = (ms: number, fn: () => void, grupo = timers) => {
    const t = setTimeout(() => {
      grupo.delete(t);
      if (!fechado) fn();
    }, ms);
    grupo.add(t);
  };
  const emit = (ev: ServerEvent) => depois(0, () => ouvintes.forEach((fn) => fn(ev)));

  // ---- "voz": harmônicos de ~140 Hz com sílabas de ~5 Hz ----
  function tocar(ms: number): () => void {
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(dest);
    const oscs = [140, 280, 420].map((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = i ? "sine" : "triangle";
      osc.frequency.value = f;
      const gi = ctx.createGain();
      gi.gain.value = 0.3 / (i + 1);
      osc.connect(gi).connect(g);
      osc.start();
      return osc;
    });
    const t0 = ctx.currentTime;
    // sílabas só até o fim da fala (uma rampa depois do zero deixaria um zumbido no ar)
    for (let t = 0; t + 0.2 <= ms / 1000; t += 0.2) {
      g.gain.setValueAtTime(0.05, t0 + t);
      g.gain.linearRampToValueAtTime(0.9, t0 + t + 0.08);
      g.gain.linearRampToValueAtTime(0.1, t0 + t + 0.18);
    }
    g.gain.setValueAtTime(0, t0 + ms / 1000);
    let parado = false;
    const parar = () => {
      if (parado) return;
      parado = true;
      try {
        g.gain.cancelScheduledValues(ctx.currentTime);
        g.gain.setValueAtTime(0, ctx.currentTime);
        oscs.forEach((x) => x.stop());
        g.disconnect();
      } catch {
        /* contexto fechado */
      }
    };
    return parar;
  }

  // ---- respostas de mentirinha ----
  function gerar(): { texto: string; ferramentas: Ferr[] } {
    const ultimo = itens.at(-1);
    const notas = itens.filter((i) => i.role === "system" && i.text.includes("Nas próximas respostas")).map((i) => i.text.split(": ").slice(1).join(": "));
    const lembrete = notas.length ? ` Lembrei: ${notas.at(-1)}.` : "";
    const despedida = (t: string) => ({ texto: t, ferramentas: [{ name: FERRAMENTA_ENCERRAR, args: {} }] });
    if (o.frase) return { texto: o.frase, ferramentas: [] };
    if (ultimo?.role === "system") {
      if (ultimo.text.startsWith("[A criança atendeu"))
        return { texto: foto ? `Oi, ${nome}! Aqui é ${foto}. Tudo bem com você?` : `Ho, ho, ho! Olá, ${nome}! Tudo bem com você?`, ferramentas: [] };
      if (ultimo.text.startsWith("[A ligação caiu")) return { texto: "Ho, ho, ho! O sinal do Polo Norte falhou um pouquinho, mas já voltou.", ferramentas: [] };
      if (/despeça/i.test(ultimo.text)) return despedida(`Ho, ho, ho! Foi muito bom falar com você, ${nome}. Feliz Natal!`);
      if (ultimo.text.startsWith(MARCA_PAIS) && !ultimo.text.includes("Nas próximas respostas"))
        return { texto: `Ho, ho, ho! Os duendes me contaram uma coisa: ${ultimo.text.slice(MARCA_PAIS.length).trim()}.`, ferramentas: [] };
    }
    const fala = [...itens].reverse().find((i) => i.role === "user")?.text ?? "";
    if (/tchau/i.test(fala)) return despedida(`Tchau, ${nome}! Feliz Natal!`);
    if (/dinossauro/i.test(fala))
      return {
        texto: `Um dinossauro verde que ruge! Vou anotar no meu livro. E o que mais você me conta?${lembrete}`,
        ferramentas: [{ name: FERRAMENTA_PEDIDO, args: { descricao: "dinossauro verde que ruge" } }],
      };
    // resposta longa DE PROPÓSITO: o teste de interrupção precisa de tempo para a criança falar por cima
    if (/^oi/i.test(fala))
      return {
        texto: `Ho, ho, ho! Que bom ouvir a sua voz, ${nome}! Aqui no Polo Norte está nevando muito e as renas estão brincando lá fora. Me conta, o que você mais gosta de fazer?${lembrete}`,
        ferramentas: [],
      };
    return { texto: `Ho, ho, ho! Que legal! E o que mais?${lembrete}`, ferramentas: [] };
  }

  function cortar(motivo: "turn_detected" | "client_cancelled") {
    const r = atual;
    if (!r) return;
    r.timers.forEach((t) => clearTimeout(t));
    r.timers.clear();
    r.parar();
    if (r.tocando) {
      r.tocando = false;
      emit({ type: "output_audio_buffer.cleared", response_id: r.id });
    }
    if (!r.feita) {
      r.feita = true;
      emit({ type: "response.done", response: { id: r.id, status: "cancelled", status_details: { reason: motivo }, output: [] } });
    }
  }

  function responder() {
    if (fechado) return;
    if (atual && !atual.feita) return emit({ type: "error", error: { code: "conversation_already_has_active_response" } });
    const { texto, ferramentas } = gerar();
    const id = `resp_${++seq}`;
    const itemId = `item_a${seq}`;
    const ms = Math.min(8000, Math.max(600, texto.length * 55));
    const grupo = new Set<ReturnType<typeof setTimeout>>();
    const r = { id, feita: false, tocando: false, parar: () => {}, timers: grupo };
    atual = r;
    itens.push({ role: "assistant", text: texto });
    emit({ type: "response.created", response: { id } });
    depois(
      150,
      () => {
        r.tocando = true;
        r.parar = tocar(ms);
        emit({ type: "output_audio_buffer.started", response_id: id });
        const pedacos = texto.match(/.{1,12}/g) ?? [];
        pedacos.forEach((p, i) => depois((i * ms * 0.4) / pedacos.length, () => emit({ type: "response.output_audio_transcript.delta", response_id: id, item_id: itemId, delta: p }), grupo));
        depois(ms * 0.45, () => {
          emit({ type: "response.output_audio_transcript.done", response_id: id, item_id: itemId, transcript: texto });
          r.feita = true;
          const output = [
            { type: "message", role: "assistant", content: [{ type: "output_audio" }] },
            ...ferramentas.map((f, i) => ({ type: "function_call", name: f.name, call_id: `call_${seq}_${i}`, arguments: JSON.stringify(f.args) })),
          ];
          emit({ type: "response.done", response: { id, status: "completed", output } });
        }, grupo);
        depois(ms, () => {
          r.tocando = false;
          r.parar();
          emit({ type: "output_audio_buffer.stopped", response_id: id });
        }, grupo);
      },
      grupo,
    );
  }

  // ---- VAD de mentirinha no microfone (o falso do Chromium repete uma fala gravada) ----
  let vad: ReturnType<typeof setInterval> | null = null;
  let fonte: MediaStreamAudioSourceNode | null = null;
  if (mic?.getAudioTracks().length && !o.frase) {
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    fonte = ctx.createMediaStreamSource(mic);
    fonte.connect(an);
    const buf = new Float32Array(1024);
    let falando = false;
    let acima = 0;
    let abaixo = 0;
    let itemId = "";
    vad = setInterval(() => {
      an.getFloatTimeDomainData(buf);
      let s = 0;
      for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
      const ativo = mic.getAudioTracks().some((t) => t.enabled) && Math.sqrt(s / buf.length) > 0.015;
      if (!falando) {
        acima = ativo ? acima + 30 : 0;
        if (acima < 150) return;
        falando = true;
        abaixo = 0;
        itemId = `item_u${++seq}`;
        emit({ type: "input_audio_buffer.speech_started", item_id: itemId });
        if (o.interromper !== false && atual && (atual.tocando || !atual.feita)) cortar("turn_detected");
      } else {
        abaixo = ativo ? 0 : abaixo + 30;
        if (abaixo < 700) return;
        falando = false;
        acima = 0;
        const texto = FRASES_CRIANCA[turnos++ % FRASES_CRIANCA.length];
        itens.push({ role: "user", text: texto });
        emit({ type: "input_audio_buffer.speech_stopped", item_id: itemId });
        emit({ type: "input_audio_buffer.committed", item_id: itemId });
        const id = itemId;
        depois(250, () => emit({ type: "conversation.item.input_audio_transcription.completed", item_id: id, transcript: texto }));
        depois(300, responder);
      }
    }, 30);
  }

  const link: RealtimeLink = {
    audio: dest.stream,
    send(ev: ClientEvent) {
      if (fechado) return;
      if (ev.type === "conversation.item.create") {
        const item = (ev.item ?? {}) as { type?: string; role?: string; content?: { text?: string }[] };
        if (item.type === "message") itens.push({ role: item.role ?? "user", text: item.content?.[0]?.text ?? "" });
      } else if (ev.type === "response.create") responder();
      else if (ev.type === "response.cancel" || ev.type === "output_audio_buffer.clear") cortar("client_cancelled");
    },
    onEvent: (fn) => void ouvintes.add(fn),
    onStatus: (fn) => void status.add(fn),
    close() {
      if (fechado) return;
      fechado = true;
      atual?.parar();
      atual?.timers.forEach((t) => clearTimeout(t));
      timers.forEach((t) => clearTimeout(t));
      if (vad) clearInterval(vad);
      try {
        fonte?.disconnect();
      } catch {
        /* já desligado */
      }
      dest.stream.getTracks().forEach((t) => t.stop());
      if (typeof window !== "undefined" && window.__mockRealtime === gancho) delete window.__mockRealtime;
    },
  };
  const gancho = {
    derrubar() {
      if (!fechado) status.forEach((fn) => fn("caiu"));
    },
  };
  if (typeof window !== "undefined") window.__mockRealtime = gancho;
  emit({ type: "session.created", session: { model: "simulado" } });
  return link;
}
