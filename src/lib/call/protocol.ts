// Eventos da OpenAI Realtime usados pela ligação (formato GA). Funções puras: testadas em tests/unit/call-protocol.
import { FERRAMENTA_ENCERRAR, FERRAMENTA_PEDIDO, MARCA_PAIS } from "@/lib/types";
import type { ClientEvent, ServerEvent } from "./link";

/** Item de sistema na conversa (instruções dos pais, atender, reconexão). */
export const itemSistema = (texto: string): ClientEvent => ({
  type: "conversation.item.create",
  item: { type: "message", role: "system", content: [{ type: "input_text", text: texto }] },
});

/** Fala digitada pelos pais no lugar da criança. */
export const itemCrianca = (texto: string): ClientEvent => ({
  type: "conversation.item.create",
  item: { type: "message", role: "user", content: [{ type: "input_text", text: texto }] },
});

export const resultadoFerramenta = (callId: string, saida: unknown): ClientEvent => ({
  type: "conversation.item.create",
  item: { type: "function_call_output", call_id: callId, output: JSON.stringify(saida) },
});

export const responder = (): ClientEvent => ({ type: "response.create" });
export const cancelar = (): ClientEvent => ({ type: "response.cancel" });
/** WebRTC: corta o áudio que já estava saindo (o servidor também trunca o que a criança não ouviu). */
export const limparSaida = (): ClientEvent => ({ type: "output_audio_buffer.clear" });

/** `nome`: o personagem com foto (null = Papai Noel). Lembrar quem ele é na 1ª fala evita que caia no Papai Noel. */
export const atendeu = (nome: string | null) =>
  `[A criança atendeu a chamada agora. ${nome ? `Você é ${nome}: cumprimente como ${nome}` : "Cumprimente"} numa frase curta, faça uma pergunta simples e espere ela responder.]`;
export const VOLTOU = "[A ligação caiu e voltou agora. Diga numa frase curta que o sinal falhou e continue de onde parou, com uma pergunta só.]";

export const instrucaoAgora = (t: string) => `${MARCA_PAIS} ${t}`;
export const instrucaoDepois = (t: string) => `${MARCA_PAIS} Nas próximas respostas, siga com discrição: ${t}`;

export const pedidoDespedida = (nome: string | null) =>
  `Despeça-se agora com muito carinho, numa ou duas frases, ${nome ? `do jeito de ${nome}` : "deseje feliz Natal"} e então chame encerrar_ligacao.`;

export type Ferramenta = { name: typeof FERRAMENTA_ENCERRAR } | { name: typeof FERRAMENTA_PEDIDO; descricao: string; callId: string };

type ItemSaida = { type?: string; name?: string; call_id?: string; arguments?: string; role?: string; content?: { type?: string }[] };
type RespostaFeita = { id?: string; status?: string; status_details?: { reason?: string; error?: { code?: string; message?: string } }; output?: ItemSaida[] };

export type Desfecho = {
  id: string;
  status: string;
  /** Motivo do cancelamento/erro, para o registro técnico. */
  motivo: string;
  ferramentas: Ferramenta[];
  /** A resposta teve fala (item de mensagem do personagem). */
  falou: boolean;
  /** Ferramentas desconhecidas ou com argumentos quebrados: respondemos para o modelo não ficar esperando. */
  outrasChamadas: string[];
};

function lerDescricao(args: string | undefined): string {
  try {
    const j = JSON.parse(args || "{}") as { descricao?: unknown };
    return typeof j.descricao === "string" ? j.descricao.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  } catch {
    return "";
  }
}

/** Lê o evento response.done: status, se falou, e as ferramentas chamadas. */
export function lerDesfecho(ev: ServerEvent): Desfecho {
  const r = (ev.response ?? {}) as RespostaFeita;
  const ferramentas: Ferramenta[] = [];
  const outrasChamadas: string[] = [];
  let falou = false;
  for (const item of r.output ?? []) {
    if (item.type === "message" && item.role === "assistant") falou = true;
    if (item.type !== "function_call") continue;
    if (item.name === FERRAMENTA_ENCERRAR) ferramentas.push({ name: FERRAMENTA_ENCERRAR });
    else if (item.name === FERRAMENTA_PEDIDO && item.call_id) {
      const descricao = lerDescricao(item.arguments);
      if (descricao) ferramentas.push({ name: FERRAMENTA_PEDIDO, descricao, callId: item.call_id });
      else outrasChamadas.push(item.call_id);
    } else if (item.call_id) outrasChamadas.push(item.call_id);
  }
  const d = r.status_details;
  return {
    id: r.id ?? "",
    status: r.status ?? "completed",
    motivo: d?.error?.code ?? d?.reason ?? "",
    ferramentas,
    falou,
    outrasChamadas,
  };
}

/** Legenda: o fim do que o personagem já disse nesta resposta (no máximo ~2 frases). */
export function legendaDe(texto: string, max = 140): string {
  const t = texto.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const corte = t.slice(-max);
  const i = corte.search(/[.!?…]\s/);
  return i >= 0 && i < corte.length - 20 ? corte.slice(i + 2) : corte.replace(/^\S*\s/, "");
}
