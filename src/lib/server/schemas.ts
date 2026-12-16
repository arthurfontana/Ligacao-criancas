import "server-only";
import { z } from "zod";

/** Esquemas Zod dos pedidos (limites do plano §4.2). Campos desconhecidos são descartados. */

const txt = (max: number) => z.string().max(max);
const opt = (max: number) => z.string().max(max).optional();

export const CriancaSchema = z.object({
  nome: txt(40),
  idade: opt(3),
  familia: opt(300),
  detalhes: opt(1200),
});

export const PersonagemSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("papai-noel") }),
  z.object({
    tipo: z.literal("foto"),
    nome: txt(40),
    descricao: txt(1200),
    jeito: opt(300),
    local: opt(60),
  }),
]);

export const ConversaCfgSchema = z.object({
  crianca: CriancaSchema,
  missao: txt(1500),
  personagem: PersonagemSchema,
});

export const FalaSchema = z.object({ role: z.enum(["user", "assistant", "pais"]), content: txt(1500) });
export const FalasSchema = z.array(FalaSchema).max(80);

export const CodigoSchema = z.string().max(200);
export const TokenSchema = z.string().min(1).max(600);

export const TurnoMetaSchema = z.object({
  action: z.enum(["abertura", "turno", "texto", "responder"]),
  token: TokenSchema,
  cfg: ConversaCfgSchema,
  voz: z.string().max(60),
  messages: FalasSchema,
  notas: z.array(txt(500)).max(10).optional(),
  texto: opt(500),
  instrucao: opt(500),
});

export const SessaoPedidoSchema = z.object({ codigo: CodigoSchema, cfg: ConversaCfgSchema, voz: z.string().max(60).optional() });
export const VozesPedidoSchema = z.object({ codigo: CodigoSchema });
export const VozTestePedidoSchema = z.object({
  codigo: CodigoSchema,
  voz: z.string().max(60),
  personagem: z.enum(["papai-noel", "foto"]).optional(),
});
export const ResumoPedidoSchema = z.object({
  token: TokenSchema,
  cfg: ConversaCfgSchema,
  messages: FalasSchema,
  pedidos: z.array(txt(300)).max(30),
});

export const MAX_AUDIO = 2 * 1024 * 1024;
