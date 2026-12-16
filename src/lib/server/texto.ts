/**
 * Limpeza do texto do modelo e divisão em frases (portado da referência: cleanText e makeSplitter).
 * Puro, sem segredos: pode ser testado e reaproveitado em qualquer lugar.
 */

const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}]/gu;

/**
 * Tira o que não pode ser falado: raciocínio (<think>), marcas de ferramenta ([[...]]), ações entre
 * asteriscos, emojis e markdown simples. Com final=false (texto ainda chegando) também tira o começo
 * de uma marca no fim ("[[enc", "*ri", "<thi"), para nunca falar pedaço de marca.
 * O resultado de um texto parcial é sempre prefixo do resultado do texto completo (o divisor depende disso).
 */
export function cleanText(t: string, final: boolean): string {
  let s = String(t ?? "");
  s = s.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/<think>[\s\S]*$/i, "").replace(/<\/think>/gi, "");
  s = s.replace(/\[\[[^\]]*\]\]/g, "");
  s = s.replace(/\[\s*(?:encerrar_ligacao|anotar_pedido)[^\]]*\]/gi, "");
  s = s.replace(/\bencerrar_ligacao\b/gi, "");
  s = s.replace(/\[FIM\]/g, "");
  s = s.replace(/\*[^*]*\*/g, "");
  s = s.replace(EMOJI, "");
  s = s.replace(/`+/g, "");
  s = s.replace(/^[ \t]*#{1,6}[ \t]+/gm, "");
  s = s.replace(/^[ \t]*[-•][ \t]+/gm, "");
  if (final) return s.replace(/\[\[[^\]]*$/, "").replace(/\*/g, "");
  return s.replace(/\[[^\]]*$/, "").replace(/\*[^*]*$/, "").replace(/<[a-z/]*$/i, "");
}

export type Ferramentas = { encerrar: boolean; pedidos: string[] };

/** Ferramentas pedidas pelo modelo no texto completo: [[encerrar_ligacao]] e [[anotar_pedido: ...]]. */
export function extractTools(texto: string): Ferramentas {
  const t = String(texto ?? "").replace(/<think>[\s\S]*?<\/think>/gi, "");
  const encerrar = /\[{1,2}\s*encerrar_ligacao\s*\]{1,2}/i.test(t) || /\bencerrar_ligacao\b/i.test(t);
  const pedidos: string[] = [];
  for (const m of t.matchAll(/\[{1,2}\s*anotar_pedido\s*:\s*([^\]]*?)\s*\]{1,2}/gi)) {
    const d = m[1].replace(/\s+/g, " ").trim().slice(0, 200);
    if (d && !pedidos.some((p) => p.toLowerCase() === d.toLowerCase())) pedidos.push(d);
  }
  return { encerrar, pedidos };
}

const ABREVIACOES = new Set(["sr", "sra", "srta", "dr", "dra", "prof", "profa", "sto", "sta", "etc"]);
const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const temPalavra = (s: string) => /[\p{L}\p{N}]/u.test(s);

/**
 * Fim da próxima frase a partir de `from` (índice logo depois da pontuação), ou -1 se ainda não dá
 * para saber. Não quebra número decimal ("3.5"), abreviação ("Sr. Noel") nem reticências no meio
 * da frase ("Ho, ho... que bom!").
 */
function nextBoundary(c: string, from: number, final: boolean): number {
  const re = /[.!?…]+["”»')]*/g;
  re.lastIndex = from;
  for (let m = re.exec(c); m; m = re.exec(c)) {
    const end = m.index + m[0].length;
    if (end >= c.length) return -1; // sem espaço depois ainda: pode ser "3." de "3.5"
    if (!/\s/.test(c[end])) continue;
    if (m[0] === ".") {
      const palavra = c.slice(from, m.index).match(/([\p{L}]+)$/u)?.[1]?.toLowerCase();
      if (palavra && ABREVIACOES.has(palavra)) continue;
    }
    if (m[0].includes("…") || m[0].includes("..")) {
      const prox = c.slice(end).match(/\S/)?.[0];
      if (!prox) return final ? end : -1;
      if (/\p{Ll}/u.test(prox)) continue;
    }
    return end;
  }
  return -1;
}

/**
 * Divisor de frases para texto em fluxo. Chame com o texto ACUMULADO a cada pedaço (final=false)
 * e uma última vez com final=true. `emit` recebe cada frase limpa uma única vez, em ordem.
 */
export function makeSplitter(emit: (frase: string) => void): (acumulado: string, final: boolean) => void {
  let idx = 0;
  return (acumulado, final) => {
    const c = cleanText(acumulado, final);
    if (idx > c.length) idx = c.length;
    for (let end = nextBoundary(c, idx, final); end >= 0; end = nextBoundary(c, idx, final)) {
      const s = norm(c.slice(idx, end));
      idx = end;
      if (temPalavra(s)) emit(s);
    }
    if (final) {
      const s = norm(c.slice(idx));
      idx = c.length;
      if (temPalavra(s)) emit(s);
    }
  };
}

/** Texto todo, limpo, numa linha (para o histórico e testes). */
export const cleanAll = (t: string) => norm(cleanText(t, true));
