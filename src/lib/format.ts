/** Formatação de tempo e números para as telas (puro, sem acesso a window). */

/** Cronômetro: 0 → "00:00", 65 000 → "01:05", 3 725 000 → "62:05". */
export function fmt(ms: number): string {
  const total = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** Duração falada: "45 segundos", "1 minuto", "3 minutos e 12 segundos". */
export function fmtDuracao(ms: number): string {
  const total = Number.isFinite(ms) && ms > 0 ? Math.round(ms / 1000) : 0;
  const m = Math.floor(total / 60);
  const s = total % 60;
  const min = m === 1 ? "1 minuto" : `${m} minutos`;
  const seg = s === 1 ? "1 segundo" : `${s} segundos`;
  if (m === 0) return seg;
  return s === 0 ? min : `${min} e ${seg}`;
}

/** Número com vírgula decimal, como se escreve no Brasil: 0.88 → "0,88". */
export function fmtNum(n: number, casas = 2): string {
  return n.toFixed(casas).replace(".", ",");
}
