/**
 * Enquadramento da cena. Puro, sem DOM.
 * Portado da referência: retrato no celular, paisagem no computador, sem cortar o rosto.
 * O "mundo" da cena mede (W x H) unidades; a cena escala para cobrir a tela inteira.
 */
export interface ViewSize {
  W: number;
  H: number;
}

export function viewFor(aspecto: number): ViewSize {
  // aspecto inválido (0, NaN, negativo) cai no retrato do celular em vez de quebrar a conta
  const a = Number.isFinite(aspecto) && aspecto > 0 ? aspecto : 390 / 844;
  let H = Math.max(480, Math.min(700, 300 / a));
  let W = H * a;
  if (W < 300) {
    W = 300;
    H = W / a;
  }
  return { W, H };
}
