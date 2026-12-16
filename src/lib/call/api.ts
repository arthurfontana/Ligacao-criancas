/**
 * Contrato do controlador da ligação (navegador). Implementação: Agente V (src/lib/call/*).
 * Consumidores: telas (Agente T) e diagnóstico. Dono do contrato: coordenação.
 */
import type { ConversaCfg } from "@/lib/types";

/** Ciclo da ligação. */
export type CallPhase =
  | "idle" // criado, nada aconteceu
  | "preparando" // prepare() em andamento (sessão, microfone, VAD, saudação)
  | "tocando" // telefone tocando (a saudação pode ainda estar chegando)
  | "conectado" // atendeu: conversa contínua
  | "encerrando" // despedida tocando / aceno antes de fechar
  | "encerrada"; // fim: nada mais fala, microfone e conexões fechados

/** Estado da conversa dentro de "conectado". */
export type CallMode = "ouvindo" | "pensando" | "falando" | "pausado";

export type CallErrorKind =
  | "codigo" // código de acesso errado (401 de /api/sessao)
  | "microfone" // permissão negada ou sem microfone
  | "suporte" // navegador sem getUserMedia/AudioWorklet/WebAssembly
  | "provedor" // a IA (NVIDIA) falhou
  | "rede" // sem internet / conexão caiu duas vezes
  | "limite" // limite de ligações por hora ou tempo máximo
  | "config"; // servidor sem variáveis (500)

export type CallError = { kind: CallErrorKind; message: string; retryable: boolean };

export type TranscriptItem = {
  id: number;
  role: "user" | "assistant" | "pais" | "aviso";
  text: string;
  /** Resposta interrompida: a parte não ouvida aparece em cinza. */
  unheard?: boolean;
};

export type EndReason = "personagem" | "pais" | "crianca" | "tempo" | "erro" | "recusou";

export type CallState = {
  phase: CallPhase;
  mode: CallMode;
  /** Epoch ms de quando a criança atendeu. */
  startedAt: number | null;
  endedAt: number | null;
  /** Microfone da criança no mudo (botão discreto). */
  muted: boolean;
  /** Transcrição ao vivo (painel dos pais). */
  transcript: TranscriptItem[];
  /** Frase atual do personagem (legenda opcional). "" quando calado. */
  caption: string;
  /** Pedidos anotados pela ferramenta anotar_pedido. */
  pedidos: string[];
  /** Instruções "usar na próxima resposta" em vigor. */
  notas: string[];
  error: CallError | null;
  /** "Sinal fraco no Polo Norte": reconectando (uma tentativa). */
  reconnecting: boolean;
  /** A saudação já chegou (áudio pronto para tocar ao atender). */
  greetingReady: boolean;
  /** A voz do servidor falhou e a voz do aparelho está em uso. */
  deviceVoice: boolean;
  maxMinutos: number;
  endReason: EndReason | null;
};

export type CallOptions = {
  /** Código de acesso dos pais (guardado no aparelho). */
  codigo: string;
  cfg: ConversaCfg;
  /** Id da voz, ex.: "PT-BR.Diego". */
  voz: string;
  /** playbackRate da voz (0,75–1,1). Abaixo de 1 = mais grave e devagar. */
  tom: number;
  /** Silêncio que encerra a fala da criança (VAD), em ms. */
  silencioMs: number;
  /** Interromper o personagem quando a criança fala (barge-in). */
  interromper: boolean;
};

export interface CallController {
  getState(): CallState;
  /** Chama fn a cada mudança de estado. Devolve a função de cancelar. */
  subscribe(fn: (s: CallState) => void): () => void;

  /**
   * Chamar DENTRO do toque "Iniciar ligação" (gesto do usuário): cria/retoma o AudioContext na hora,
   * pede /api/sessao, abre microfone + VAD (pausado) e pede a saudação (abertura) em segundo plano.
   * Resolve quando a sessão foi aceita e o microfone abriu (a saudação pode continuar chegando).
   * Rejeita com CallError (código errado, microfone negado, provedor, rede...). Também fica em getState().error.
   */
  prepare(): Promise<void>;
  /** Toque "Jingle Bells" (Web Audio) + vibração, em laço até stopRinging/answer/decline. */
  startRinging(): void;
  stopRinging(): void;
  /** Toque "Atender": para o toque, toca a saudação (já pronta ou assim que chegar) e começa a ouvir. */
  answer(): void;
  /** Toque "Recusar": encerra sem conversar. */
  decline(): void;
  /** Desligar a qualquer momento: nada mais fala; microfone, VAD, AudioContext e fetches fechados. */
  hangup(reason?: EndReason): void;
  setMuted(muted: boolean): void;

  // ----- Painel secreto dos pais -----
  /** "Fala disso agora": interrompe o que estiver falando e pede uma resposta imediata com a instrução. */
  sayNow(instrucao: string): void;
  /** "Usar na próxima resposta": acrescenta às notas da sessão (vale para todas as respostas seguintes). */
  addNote(instrucao: string): void;
  /** "Pedir para se despedir": instrução de despedida; o personagem chama encerrar_ligacao. */
  askGoodbye(): void;
  /** "Digitar pela criança": como se a criança tivesse dito o texto. */
  typeForChild(texto: string): void;
  /** Tenta de novo depois de um erro retryable (refaz o último turno ou a saudação). */
  retry(): void;

  // ----- Para a cena e o diagnóstico -----
  /** Volume RMS (0..1) da voz do personagem neste instante, medido por um AnalyserNode na saída. */
  outputLevel(): number;
  /** true enquanto a voz do aparelho (speechSynthesis) está falando: a cena simula a boca. */
  deviceSpeaking(): boolean;
  /** Duração da conversa (desde atender), em ms. */
  durationMs(): number;
  /** Resumo para os pais (POST /api/resumo). Pode demorar; rejeita com mensagem em português. */
  fetchSummary(): Promise<string>;
  /** Registro técnico (sem conteúdo da conversa) para o relatório do diagnóstico. */
  log(): string[];
}

/** Assinatura da fábrica exportada por src/lib/call/index.ts. */
export type CreateCall = (opts: CallOptions) => CallController;
