// Dinheiro e lotes. As contas aqui repetem as do servidor só para MOSTRAR uma estimativa;
// quem manda no preço de verdade é o servidor (POST /api/reservas devolve o valor final).
const formatoReal = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const reais = (centavos) => formatoReal.format(centavos / 100);

/** Em qual lote cai o ingresso de número `posicao` (1 = o primeiro vendido do evento). */
export function loteDaPosicao(lotes, posicao) {
  let acumulado = 0;
  for (const lote of lotes) {
    acumulado += lote.quantidade;
    if (posicao <= acumulado) return lote;
  }
  return lotes[lotes.length - 1];
}

export const precoComLote = (precoBaseCentavos, lote) => Math.floor((precoBaseCentavos * lote.multiplicador_pct) / 100);

/** Lote do PRÓXIMO ingresso, quantos faltam nele e qual é o lote seguinte. */
export function situacaoDoLote(lotes, vendidos) {
  let acumulado = 0;
  for (let i = 0; i < lotes.length; i++) {
    acumulado += lotes[i].quantidade;
    if (vendidos < acumulado) return { lote: lotes[i], restantes: acumulado - vendidos, proximo: lotes[i + 1] ?? null };
  }
  const ultimo = lotes[lotes.length - 1];
  return { lote: ultimo, restantes: 0, proximo: null };
}

export function dataLonga(iso) {
  return new Date(iso).toLocaleString("pt-BR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    .replace(".,", ",");
}
export const mmss = (segundos) => {
  const s = Math.max(0, Math.floor(segundos));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};
