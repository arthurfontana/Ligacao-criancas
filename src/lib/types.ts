/**
 * Contratos compartilhados entre o servidor e o navegador (sem "server-only": usado dos dois lados).
 * Dono: coordenação. Mudou algo aqui? Avise no relatório: os outros módulos dependem destes nomes.
 */

export type Crianca = {
  nome: string;
  idade?: string;
  /** "papai Arthur, mamãe, a irmã Bia" */
  familia?: string;
  /** "Coisas que o personagem sabe" */
  detalhes?: string;
};

/** Personagem da ligação. "papai-noel" usa o desenho animado; "foto" usa uma foto estática de fundo. */
export type PersonagemCfg =
  | { tipo: "papai-noel" }
  | {
      tipo: "foto";
      /** "Vovó Lúcia", "Homem-Aranha", "Fada do Dente" */
      nome: string;
      /** Quem é e como é o personagem, escrito pelos pais. Entra como DADO nas instruções fixas. */
      descricao: string;
      /** Jeito de falar (opcional): "fala devagar, chama de meu bem" */
      jeito?: string;
      /** Aparece na barra da chamada no lugar de "Polo Norte": "Casa da vovó" */
      local?: string;
    };

/** O que o servidor precisa para montar as instruções do personagem. Vai em /api/sessao e em cada /api/turno. */
export type ConversaCfg = { crianca: Crianca; missao: string; personagem: PersonagemCfg };

/** Uma fala do histórico. "pais" = instrução dos pais (nunca dita pela criança). */
export type Fala = { role: "user" | "assistant" | "pais"; content: string };

/**
 * Ações de POST /api/turno:
 * - abertura: o personagem cumprimenta (sem áudio da criança). Pedida enquanto o telefone toca.
 * - turno: áudio da criança (campo "audio", WAV 16 kHz mono 16 bits) → transcrição → resposta → voz.
 * - texto: os pais digitaram pela criança (campo meta.texto) → resposta → voz.
 * - responder: refaz a resposta a partir do histórico; com meta.instrucao vira "fala disso agora" / despedida.
 */
export type Acao = "abertura" | "turno" | "texto" | "responder";

/** Campo "meta" (JSON em texto) do multipart de POST /api/turno. */
export type TurnoMeta = {
  action: Acao;
  /** Credencial temporária de /api/sessao. */
  token: string;
  cfg: ConversaCfg;
  /** Id da voz, ex.: "PT-BR.Diego" (ver src/lib/vozes.ts). */
  voz: string;
  /** Histórico (no máximo 80 falas de até 1500 caracteres). */
  messages: Fala[];
  /** Instruções dos pais "para as próximas respostas" (até 10, de até 500 caracteres). Entram nas instruções do sistema. */
  notas?: string[];
  /** action "texto": o que foi digitado pela criança. */
  texto?: string;
  /** action "responder": instrução dos pais para agir AGORA (o servidor acrescenta como fala "pais" no fim). */
  instrucao?: string;
};

export type SessaoPedido = { codigo: string; cfg: ConversaCfg; voz?: string };
export type SessaoResposta = {
  token: string;
  /** Epoch em ms. */
  expiraEm: number;
  maxMinutos: number;
  /** Voz efetiva (a pedida, se válida; senão SANTA_VOICE). */
  voz: string;
};

/** POST /api/vozes { codigo } → vozes disponíveis no provedor (também serve para validar o código). */
export type VozesResposta = { vozes: string[]; padrao: string };

/** POST /api/voz-teste { codigo, voz } → NDJSON (audio..., end) de uma frase FIXA de teste. */
export type VozTestePedido = { codigo: string; voz: string; personagem?: "papai-noel" | "foto" };

/** POST /api/resumo → resumo curto para os pais. Nada fica guardado no servidor. */
export type ResumoPedido = { token: string; cfg: ConversaCfg; messages: Fala[]; pedidos: string[] };
export type ResumoResposta = { resumo: string };

/** Etapa que falhou num evento de erro. "rede" só o navegador gera. */
export type Estagio = "asr" | "llm" | "tts" | "auth" | "limite" | "rede";

/**
 * Eventos NDJSON de /api/turno e /api/voz-teste (um JSON por linha). Ordem num turno:
 *   heard? → (reply → audio*)+ → tool* → end      (ou error no lugar do resto)
 * A resposta vem FRASE A FRASE: cada "reply" é uma frase já limpa (sem marcas, emojis ou asteriscos),
 * seguida dos pedaços de áudio dela. O texto completo da resposta é a junção das frases com espaço.
 */
export type LiveEvent =
  | { t: "heard"; text: string } // transcrição da fala da criança; "" = não entendeu (o turno acaba sem resposta)
  | { t: "reply"; text: string } // uma frase da resposta
  | { t: "audio"; pcm: string } // PCM int16 mono 22050 Hz em base64
  | { t: "tool"; name: "encerrar_ligacao" }
  | { t: "tool"; name: "anotar_pedido"; descricao: string }
  | { t: "tts-fallback" } // a voz do servidor falhou: o navegador fala as frases com a voz do aparelho
  | { t: "end" }
  | { t: "error"; message: string; stage: Estagio };

/** Taxa do PCM que o servidor manda (Magpie TTS). */
export const PCM_RATE = 22050;
