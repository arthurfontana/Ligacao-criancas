/**
 * Configuração dos pais, guardada só neste aparelho (localStorage). Leitura tolerante: JSON quebrado,
 * campos de tipo errado ou versões antigas nunca derrubam a tela. A foto dos personagens NÃO fica aqui
 * (vai para o IndexedDB, ver fotos.ts) e nada disto vai ao servidor além do que `paraConversaCfg` monta.
 */
import type { CallOptions } from "@/lib/call/api";
import type { ConversaCfg, PersonagemCfg, VozCfg } from "@/lib/types";
import {
  PACIENCIA_PADRAO,
  VELOCIDADE_MAX,
  VELOCIDADE_MIN,
  VELOCIDADE_PADRAO,
  VELOCIDADE_PADRAO_FOTO,
  VOZ_PADRAO,
  VOZ_PADRAO_FOTO,
  isPaciencia,
  isVozId,
  type Paciencia,
} from "@/lib/vozes";

export const CFG_KEY = "ligacao:cfg:v1";
export const CODIGO_KEY = "ligacao:codigo:v1";
export const SANTA_ID = "papai-noel";
/** Papai Noel realista (embutido): foto/rosto/3D ficam no IndexedDB sob este id. */
export const SANTA_REAL_ID = "papai-noel-realista";

/** Limites iguais aos do servidor (Zod): cortamos aqui para a ligação nunca ser recusada por tamanho. */
export const LIMITES = { nome: 40, idade: 3, familia: 300, detalhes: 1200, missao: 1500, descricao: 1200, jeito: 300, local: 60 } as const;

/** Personagem criado pelos pais (sem a foto, que fica no IndexedDB sob o mesmo id). */
export type PersonagemSalvo = {
  id: string;
  nome: string;
  descricao: string;
  jeito: string;
  local: string;
  voz: string;
  velocidade: number;
  /** A foto ganha boca, olhos e cabeça (foto viva). Padrão: ligado. */
  animar: boolean;
  /** Tem avatar 3D (.zip do LAM) guardado neste aparelho. */
  tem3d: boolean;
};

export type Settings = {
  nome: string;
  idade: string;
  familia: string;
  detalhes: string;
  missao: string;
  /** "papai-noel", "papai-noel-realista" ou o id de um personagem em `personagens`. */
  personagemId: string;
  /** Voz e velocidade do Papai Noel (as de cada personagem com foto ficam nele). */
  voz: string;
  velocidade: number;
  /** Quanto esperar a criança terminar de falar. */
  paciencia: Paciencia;
  /** O Papai Noel realista tem avatar 3D guardado neste aparelho. */
  santaReal3d: boolean;
  interromper: boolean;
  /** Som alto pelo alto-falante (a criança não interrompe: o microfone espera o personagem terminar). */
  vivaVoz: boolean;
  legendas: boolean;
  personagens: PersonagemSalvo[];
};

export const SETTINGS_PADRAO: Settings = {
  nome: "",
  idade: "",
  familia: "",
  detalhes: "",
  missao: "",
  personagemId: SANTA_ID,
  voz: VOZ_PADRAO,
  velocidade: VELOCIDADE_PADRAO,
  paciencia: PACIENCIA_PADRAO,
  santaReal3d: false,
  interromper: true,
  vivaVoz: true,
  legendas: false,
  personagens: [],
};

// ---------- leitura tolerante ----------

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const str = (v: unknown, max: number, padrao = ""): string => (typeof v === "string" ? v.slice(0, max) : padrao);
const bool = (v: unknown, padrao: boolean): boolean => (typeof v === "boolean" ? v : padrao);
function num(v: unknown, padrao: number, min: number, max: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) ? clamp(n, min, max) : padrao;
}
const vozOu = (v: unknown, padrao: string): string => (isVozId(v) ? v : padrao);

function lerPersonagem(raw: unknown): PersonagemSalvo | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" ? r.id.trim().slice(0, 60) : "";
  const nome = str(r.nome, LIMITES.nome).trim();
  if (!id || id === SANTA_ID || id === SANTA_REAL_ID || !nome) return null;
  return {
    id,
    nome,
    descricao: str(r.descricao, LIMITES.descricao),
    jeito: str(r.jeito, LIMITES.jeito),
    local: str(r.local, LIMITES.local),
    // vozes antigas (NVIDIA, "PT-BR.Diego") viram a padrão da OpenAI
    voz: vozOu(r.voz, VOZ_PADRAO_FOTO),
    velocidade: num(r.velocidade, VELOCIDADE_PADRAO_FOTO, VELOCIDADE_MIN, VELOCIDADE_MAX),
    animar: bool(r.animar, true),
    tem3d: bool(r.tem3d, false),
  };
}

/** Converte o texto guardado em `Settings` válidas. Qualquer coisa estranha vira o padrão do campo. */
export function parseSettings(raw: string | null | undefined): Settings {
  let obj: unknown = null;
  try {
    obj = raw ? JSON.parse(raw) : null;
  } catch {
    obj = null;
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return { ...SETTINGS_PADRAO, personagens: [] };
  const r = obj as Record<string, unknown>;

  const vistos = new Set<string>();
  const personagens: PersonagemSalvo[] = [];
  if (Array.isArray(r.personagens)) {
    for (const item of r.personagens.slice(0, 30)) {
      const p = lerPersonagem(item);
      if (p && !vistos.has(p.id)) {
        vistos.add(p.id);
        personagens.push(p);
      }
    }
  }
  const pid = typeof r.personagemId === "string" ? r.personagemId : SANTA_ID;
  const personagemId = pid === SANTA_ID || pid === SANTA_REAL_ID || vistos.has(pid) ? pid : SANTA_ID;

  return {
    nome: str(r.nome, LIMITES.nome),
    // a versão antiga guardava a idade como número
    idade: typeof r.idade === "number" ? String(r.idade).slice(0, LIMITES.idade) : str(r.idade, LIMITES.idade),
    familia: str(r.familia, LIMITES.familia),
    detalhes: str(r.detalhes, LIMITES.detalhes),
    missao: str(r.missao, LIMITES.missao),
    personagemId,
    voz: vozOu(r.voz, SETTINGS_PADRAO.voz),
    velocidade: num(r.velocidade, SETTINGS_PADRAO.velocidade, VELOCIDADE_MIN, VELOCIDADE_MAX),
    paciencia: isPaciencia(r.paciencia) ? r.paciencia : SETTINGS_PADRAO.paciencia,
    santaReal3d: bool(r.santaReal3d, false),
    interromper: bool(r.interromper, SETTINGS_PADRAO.interromper),
    vivaVoz: bool(r.vivaVoz, SETTINGS_PADRAO.vivaVoz),
    legendas: bool(r.legendas, SETTINGS_PADRAO.legendas),
    personagens,
  };
}

// ---------- armazenamento (todas com try/catch: modo privado e cota cheia não podem quebrar a tela) ----------

type Leitor = Pick<Storage, "getItem">;
type Escritor = Pick<Storage, "setItem" | "removeItem">;

function armazenamento(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function lerSettings(storage: Leitor | null = armazenamento()): Settings {
  try {
    return parseSettings(storage?.getItem(CFG_KEY));
  } catch {
    return parseSettings(null);
  }
}

export function salvarSettings(s: Settings, storage: Escritor | null = armazenamento()): void {
  try {
    storage?.setItem(CFG_KEY, JSON.stringify(s));
  } catch {
    /* sem espaço ou bloqueado: a configuração só não fica guardada */
  }
}

export function lerCodigo(storage: Leitor | null = armazenamento()): string {
  try {
    return storage?.getItem(CODIGO_KEY) ?? "";
  } catch {
    return "";
  }
}

export function salvarCodigo(codigo: string, storage: Escritor | null = armazenamento()): void {
  try {
    if (codigo) storage?.setItem(CODIGO_KEY, codigo);
    else storage?.removeItem(CODIGO_KEY);
  } catch {
    /* idem */
  }
}

// ---------- derivados ----------

export function novoIdPersonagem(): string {
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Personagem de foto selecionado, ou null quando é o Papai Noel. */
export function personagemSelecionado(s: Settings): PersonagemSalvo | null {
  return s.personagens.find((p) => p.id === s.personagemId) ?? null;
}

/** O Papai Noel realista está selecionado. */
export function ehSantaRealista(s: Settings): boolean {
  return s.personagemId === SANTA_REAL_ID;
}

/** Voz e velocidade em uso para o personagem selecionado. */
export function vozEmUso(s: Settings): { voz: string; velocidade: number } {
  const p = personagemSelecionado(s);
  return p ? { voz: p.voz, velocidade: p.velocidade } : { voz: s.voz, velocidade: s.velocidade };
}

/** Grava voz/velocidade no personagem selecionado (ou no Papai Noel). */
export function comVozEmUso(s: Settings, mudanca: Partial<{ voz: string; velocidade: number }>): Settings {
  const p = personagemSelecionado(s);
  if (!p) return { ...s, ...mudanca };
  return { ...s, personagens: s.personagens.map((x) => (x.id === p.id ? { ...x, ...mudanca } : x)) };
}

/** O que o servidor recebe sobre o personagem: só nome, descrição, jeito e local (nunca a foto). */
export function paraPersonagemCfg(s: Settings): PersonagemCfg {
  const p = personagemSelecionado(s);
  if (!p) return { tipo: "papai-noel" };
  const cfg: PersonagemCfg = { tipo: "foto", nome: p.nome.trim(), descricao: p.descricao.trim() || p.nome.trim() };
  if (p.jeito.trim()) cfg.jeito = p.jeito.trim();
  if (p.local.trim()) cfg.local = p.local.trim();
  return cfg;
}

export function paraConversaCfg(s: Settings): ConversaCfg {
  const crianca: ConversaCfg["crianca"] = { nome: s.nome.trim().slice(0, LIMITES.nome) || "amiguinho" };
  if (s.idade.trim()) crianca.idade = s.idade.trim().slice(0, LIMITES.idade);
  if (s.familia.trim()) crianca.familia = s.familia.trim().slice(0, LIMITES.familia);
  if (s.detalhes.trim()) crianca.detalhes = s.detalhes.trim().slice(0, LIMITES.detalhes);
  return { crianca, missao: s.missao.trim().slice(0, LIMITES.missao), personagem: paraPersonagemCfg(s) };
}

export function paraVozCfg(s: Settings): VozCfg {
  const { voz, velocidade } = vozEmUso(s);
  return { voz, velocidade, paciencia: s.paciencia, interromper: s.interromper && !s.vivaVoz };
}

export function paraCallOptions(s: Settings, codigo: string): CallOptions {
  return { codigo, cfg: paraConversaCfg(s), voz: paraVozCfg(s), vivaVoz: s.vivaVoz };
}

/** Texto do local na barra e no toque: "Polo Norte" para o Papai Noel; o local do personagem (ou nada) para foto. */
export function localDe(s: Settings): string {
  const p = personagemSelecionado(s);
  return p ? p.local.trim() : "Polo Norte";
}

export function nomeDoPersonagem(s: Settings): string {
  return personagemSelecionado(s)?.nome ?? "Papai Noel";
}
