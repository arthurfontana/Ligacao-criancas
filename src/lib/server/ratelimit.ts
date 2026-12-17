import "server-only";

/**
 * Limite simples em memória (como no Business Result). Na Vercel cada instância tem a própria memória,
 * então é um freio "de boa-fé" para não gastar os créditos da OpenAI, não uma barreira perfeita.
 */
export const LIMITES = {
  sessao: 20, // ligações (e reconexões) por hora por IP
  sessaoCredencial: 4, // reconexões por ligação
  codigoErrado: 10, // tentativas erradas por hora por IP (recusa antes de comparar)
  codigo: 60, // /api/codigo por hora por IP
  voz: 30, // /api/voz-teste por hora por IP (cada teste é uma sessão curtinha paga)
  resumo: 20, // resumos por hora por IP
  retrato: 10, // retratos por IA por hora por IP (cada um é uma imagem paga)
} as const;
export type Limite = keyof typeof LIMITES;

const JANELA = 3600_000;
const hits = new Map<string, number[]>();

const recentes = (key: string, now: number) => (hits.get(key) ?? []).filter((t) => now - t < JANELA);

/** Conta um uso e diz se ainda estava dentro do limite. */
export function allow(kind: Limite, who: string, now = Date.now()): boolean {
  const key = `${kind}:${who}`;
  const r = recentes(key, now);
  if (r.length >= LIMITES[kind]) {
    hits.set(key, r);
    return false;
  }
  r.push(now);
  hits.set(key, r);
  // Evita crescer sem fim numa instância que vive muito.
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < JANELA)) hits.delete(k);
  return true;
}

/** Já passou do limite? (não conta). */
export function blocked(kind: Limite, who: string, now = Date.now()): boolean {
  return recentes(`${kind}:${who}`, now).length >= LIMITES[kind];
}

/** Só registra (ex.: uma tentativa de código errado). */
export function hit(kind: Limite, who: string, now = Date.now()): void {
  const key = `${kind}:${who}`;
  const r = recentes(key, now);
  r.push(now);
  hits.set(key, r);
}

/** IP do cliente: o primeiro de x-forwarded-for (Vercel) ou x-real-ip. */
export function clientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return xff || req.headers.get("x-real-ip")?.trim() || "sem-ip";
}

/** Só para testes. */
export function _resetLimits(): void {
  hits.clear();
}
