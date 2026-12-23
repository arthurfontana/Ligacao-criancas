/**
 * Contrato do controlador da ligação (navegador). Consumidores: telas e diagnóstico.
 * A conversa é da OpenAI Realtime por WebRTC: a detecção de fala, a interrupção e a voz acontecem lá;
 * aqui ficam o toque, a tela, as ferramentas, o painel dos pais, o tempo máximo e a reconexão.
 */
import type { ConversaCfg, VozCfg } from "@/lib/types";

/** Ciclo da ligação. */
export type CallPhase =
  | "idle" // criado, nada aconteceu
  | "preparando" // prepare() em andamento (microfone, sessão, conexão)
  | "tocando" // telefone tocando (a conexão pode ainda estar abrindo)
  | "conectado" // atendeu: conversa contínua
  | "encerrando" // despedida tocando / aceno antes de fechar
  | "encerrada"; // fim: nada mais fala, microfone e conexões fechados

/** Estado da conversa dentro de "conectado". */
export type CallMode = "ouvindo" | "pensando" | "falando" | "pausado";

export type CallErrorKind =
  | "codigo" // código de acesso errado (401 de /api/sessao)
  | "microfone" // permissão negada ou sem microfone
  | "suporte" // navegador sem WebRTC/getUserMedia/Web Audio
  | "provedor" // a OpenAI recusou ou falhou
  | "rede" // sem internet / conexão caiu e não voltou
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
  /** Fala atual do personagem (legenda opcional). "" quando calado. */
  caption: string;
  /** Pedidos anotados pela ferramenta anotar_pedido. */
  pedidos: string[];
  /** Instruções "usar na próxima resposta" em vigor. */
  notas: string[];
  error: CallError | null;
  /** "Sinal fraco no Polo Norte": reconectando. */
  reconnecting: boolean;
  /** A conexão com a OpenAI está aberta: ao atender, o personagem fala na hora. */
  greetingReady: boolean;
  maxMinutos: number;
  endReason: EndReason | null;
  /** Simulador (LIVE_MOCK=1): conversa de mentirinha, sem OpenAI. */
  simulado: boolean;
};

export type CallOptions = {
  /** Código de acesso dos pais (guardado no aparelho). */
  codigo: string;
  cfg: ConversaCfg;
  voz: VozCfg;
  /** Som alto: microfone sem processamento de ligação e fechado enquanto o personagem fala. */
  vivaVoz?: boolean;
};

export interface CallController {
  getState(): CallState;
  /** Chama fn a cada mudança de estado. Devolve a função de cancelar. */
  subscribe(fn: (s: CallState) => void): () => void;

  /**
   * Chamar DENTRO do toque "Iniciar ligação" (gesto do usuário): cria o AudioContext na hora, abre o microfone
   * (mudo até atender), pede /api/sessao e abre a conexão WebRTC com a OpenAI enquanto o telefone toca.
   * Rejeita com CallError (código errado, microfone negado, provedor, rede...). Também fica em getState().error.
   */
  prepare(): Promise<void>;
  /** Toque "Jingle Bells" (Web Audio) + vibração, em laço até stopRinging/answer/decline. */
  startRinging(): void;
  stopRinging(): void;
  /** Toque "Atender": para o toque, liga o microfone e o personagem cumprimenta. */
  answer(): void;
  /** Toque "Recusar": encerra sem conversar. */
  decline(): void;
  /** Desligar a qualquer momento: nada mais fala; microfone, conexão e AudioContext fechados. */
  hangup(reason?: EndReason): void;
  setMuted(muted: boolean): void;
  /** "Não ouço nada": troca por onde a voz sai (Web Audio ↔ elemento de áudio). Chamar dentro de um toque. */
  switchOutput(): void;

  // ----- Painel secreto dos pais -----
  /** "Fala disso agora": interrompe o que estiver falando e pede uma resposta imediata com a instrução. */
  sayNow(instrucao: string): void;
  /** "Usar na próxima resposta": vale para as respostas seguintes. */
  addNote(instrucao: string): void;
  /** "Pedir para se despedir": o personagem se despede e chama encerrar_ligacao. */
  askGoodbye(): void;
  /** "Digitar pela criança": como se a criança tivesse dito o texto. */
  typeForChild(texto: string): void;
  /** Tenta de novo depois de um erro retryable (reconecta ou refaz a resposta). */
  retry(): void;

  // ----- Para a cena e o diagnóstico -----
  /** Volume RMS (0..1) da voz do personagem neste instante, medido por um AnalyserNode na saída. */
  outputLevel(): number;
  /** true quando o personagem fala mas o volume não pode ser medido (alguns iPhones): a cena simula a boca. */
  simulatedTalk(): boolean;
  /** Duração da conversa (desde atender), em ms. */
  durationMs(): number;
  /** Resumo para os pais (POST /api/resumo). Rejeita com mensagem em português. */
  fetchSummary(): Promise<string>;
  /** Registro técnico (sem conteúdo da conversa) para o relatório do diagnóstico. */
  log(): string[];
}

/** Assinatura da fábrica exportada por src/lib/call/index.ts. */
export type CreateCall = (opts: CallOptions) => CallController;
