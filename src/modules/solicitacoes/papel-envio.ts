/**
 * Tamanho da letra do papel de envio (A4 deitado): a maior que cabe na folha, pelo tamanho dos nomes. PURO, testado em
 * papel-envio.test.ts. Calcula sem medir a tela, porque a medida antes de imprimir não é a do papel.
 */
const PT_MM = 0.3528;
const LARGURA_MM = 297 - 2 * 25; // margens dos lados
/** Altura para DE, PARA e o destinatário: a folha menos as margens, a linha do logo/QR e a data, com folga. */
const ALTURA_MM = (210 - 2 * 18 - 20 - 12) * 0.92;
/** Largura média de uma letra maiúscula em negrito, em "em" (o Segoe UI/Aptos em caixa alta fica perto disto). */
const LARGURA_LETRA = 0.66;
const ENTRELINHA = 1.25;
export const LETRA_MAXIMA_PT = 60;
export const LETRA_MINIMA_PT = 20;

/** Quantas linhas o texto ocupa quebrando nas palavras, com `cabem` letras por linha. */
export function linhasNecessarias(texto: string, cabem: number) {
  let linhas = 0;
  let atual = 0;
  for (const palavra of texto.trim().split(/\s+/).filter(Boolean)) {
    const n = palavra.length;
    if (atual && atual + 1 + n <= cabem) atual += 1 + n;
    else {
      linhas += Math.max(1, Math.ceil(n / cabem));
      atual = n % cabem || Math.min(n, cabem);
    }
  }
  return Math.max(1, linhas);
}

/** A maior letra (em pt, de 2 em 2) em que os blocos cabem na folha. */
export function letraDoPapel(blocos: string[]) {
  for (let pt = LETRA_MAXIMA_PT; pt > LETRA_MINIMA_PT; pt -= 2) {
    const cabem = Math.floor(LARGURA_MM / (pt * PT_MM * LARGURA_LETRA));
    const linhas = blocos.reduce((s, b) => s + linhasNecessarias(b, cabem), 0);
    if (linhas * pt * PT_MM * ENTRELINHA <= ALTURA_MM) return pt;
  }
  return LETRA_MINIMA_PT;
}
