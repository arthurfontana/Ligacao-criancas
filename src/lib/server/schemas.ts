import "server-only";
import { z } from "zod";

/** Esquemas Zod dos pedidos. Campos desconhecidos são descartados. */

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

export const VozCfgSchema = z.object({
  voz: z.string().max(70),
  velocidade: z.number().finite(),
  paciencia: z.enum(["alta", "media", "baixa"]),
  interromper: z.boolean(),
});

export const FalaSchema = z.object({ role: z.enum(["user", "assistant", "pais"]), content: txt(1500) });
export const FalasSchema = z.array(FalaSchema).max(80);

export const CodigoSchema = z.string().max(200);
export const TokenSchema = z.string().min(1).max(600);
/** Uma oferta SDP real tem uns 3 a 6 KB. */
export const SdpSchema = z.string().min(10).max(20_000);

export const SessaoPedidoSchema = z
  .object({
    codigo: CodigoSchema.optional(),
    token: TokenSchema.optional(),
    cfg: ConversaCfgSchema,
    voz: VozCfgSchema,
    sdp: SdpSchema,
    historico: FalasSchema.optional(),
    notas: z.array(txt(500)).max(10).optional(),
  })
  .refine((p) => !!p.codigo || !!p.token, { message: "codigo ou token" });

export const CodigoPedidoSchema = z.object({ codigo: CodigoSchema });

export const VozTestePedidoSchema = z.object({
  codigo: CodigoSchema,
  voz: z.string().max(70),
  velocidade: z.number().finite(),
  personagem: z.enum(["papai-noel", "foto"]),
  sdp: SdpSchema,
});

export const ResumoPedidoSchema = z.object({
  token: TokenSchema,
  cfg: ConversaCfgSchema,
  messages: FalasSchema,
  pedidos: z.array(txt(300)).max(30),
});

const IMAGEM_DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export const RetratoPedidoSchema = z
  .object({
    codigo: z.string().min(1).max(100),
    modo: z.enum(["papai-noel", "descricao", "foto"]),
    nome: opt(40),
    descricao: opt(1200),
    imagem: z.string().max(3_000_000).regex(IMAGEM_DATA_URL).optional(),
  })
  .refine((p) => p.modo !== "foto" || !!p.imagem, { message: "foto exige imagem" })
  .refine((p) => p.modo !== "descricao" || !!(p.descricao?.trim() || p.nome?.trim()), { message: "descricao exige descricao ou nome" });
