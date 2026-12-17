/**
 * Contratos compartilhados entre o servidor e o navegador (sem "server-only": usado dos dois lados).
 * Arquitetura: o navegador abre um RTCPeerConnection e manda a oferta SDP para /api/sessao; o servidor monta
 * as instruções do personagem, chama a OpenAI Realtime (POST /v1/realtime/calls) com a chave e devolve a
 * resposta SDP. Daí em diante áudio e eventos vão direto entre o celular e a OpenAI. A chave nunca sai do servidor.
 */
import type { Paciencia } from "./vozes";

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

/** O que o servidor precisa para montar as instruções do personagem. */
export type ConversaCfg = { crianca: Crianca; missao: string; personagem: PersonagemCfg };

/** Voz e escuta da ligação. */
export type VozCfg = {
  /** "cedar", "marin"... (ver src/lib/vozes.ts) */
  voz: string;
  /** 0,8–1,2 (audio.output.speed). */
  velocidade: number;
  /** Quanto esperar a criança terminar de falar (semantic_vad). */
  paciencia: Paciencia;
  /** A criança pode interromper o personagem (barge-in). */
  interromper: boolean;
};

/** Uma fala do histórico. "pais" = instrução dos pais (nunca dita pela criança). */
export type Fala = { role: "user" | "assistant" | "pais"; content: string };

/** POST /api/sessao: começa (com o código) ou retoma (com a credencial) uma ligação. */
export type SessaoPedido = {
  /** Código de acesso dos pais (primeira conexão). */
  codigo?: string;
  /** Credencial da ligação (reconexão depois de o sinal cair). */
  token?: string;
  cfg: ConversaCfg;
  voz: VozCfg;
  /** Oferta SDP do RTCPeerConnection do navegador. */
  sdp: string;
  /** Reconexão: últimas falas, para o personagem continuar de onde parou. */
  historico?: Fala[];
  /** Instruções "usar nas próximas respostas" em vigor (reconexão). */
  notas?: string[];
};

export type SessaoResposta = {
  /** Resposta SDP da OpenAI. Vazia no simulador. */
  sdp: string;
  /** Simulador (LIVE_MOCK=1, nunca em produção): o navegador usa uma conversa de mentirinha. */
  simulado: boolean;
  /** Credencial desta ligação (reconexão e resumo). */
  token: string;
  /** Epoch em ms. */
  expiraEm: number;
  maxMinutos: number;
  /** Epoch em ms do começo da ligação (a primeira sessão). */
  inicio: number;
  modelo: string;
};

/** POST /api/codigo { codigo } → confere o código (sem gastar nada na OpenAI). */
export type CodigoPedido = { codigo: string };
export type CodigoResposta = { ok: true; simulado: boolean; modelo: string };

/** POST /api/voz-teste → uma sessão curtíssima que só fala uma frase FIXA (botão "Testar voz" e diagnóstico). */
export type VozTestePedido = { codigo: string; voz: string; velocidade: number; personagem: "papai-noel" | "foto"; sdp: string };
export type VozTesteResposta = { sdp: string; simulado: boolean; frase: string };

/** POST /api/resumo → resumo curto para os pais. Nada fica guardado no servidor. */
export type ResumoPedido = { token: string; cfg: ConversaCfg; messages: Fala[]; pedidos: string[] };
export type ResumoResposta = { resumo: string };

/** Nomes das ferramentas que o personagem pode chamar (function calling da Realtime). */
export const FERRAMENTA_ENCERRAR = "encerrar_ligacao";
export const FERRAMENTA_PEDIDO = "anotar_pedido";

/** Marca das instruções dos pais dentro da conversa (itens de sistema). */
export const MARCA_PAIS = "[INSTRUÇÃO DOS PAIS]";

/**
 * POST /api/retrato → retrato realista criado por IA (OpenAI Images), para a foto viva.
 * - "papai-noel": o rosto do Papai Noel realista (descrição fixa no servidor);
 * - "descricao": um retrato a partir do nome e da descrição do personagem;
 * - "foto": deixa realista a foto/desenho enviado (a imagem vai à OpenAI só para isso; nada fica guardado).
 */
export type RetratoModo = "papai-noel" | "descricao" | "foto";
export type RetratoPedido = {
  codigo: string;
  modo: RetratoModo;
  nome?: string;
  descricao?: string;
  /** Só no modo "foto": data URL JPEG/PNG/WebP, já reduzida no aparelho (≤ 1600 px). */
  imagem?: string;
};
export type RetratoResposta = {
  /** data URL (image/jpeg ou image/png). */
  imagem: string;
  simulado: boolean;
  modelo: string;
};
