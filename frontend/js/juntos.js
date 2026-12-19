// "Lugares juntos": acha, dentro de um setor, uma fileira com N cadeiras livres lado a lado,
// perto do meio da fileira e de uma altura confortável (cerca de 40% do caminho até o fundo).

/**
 * @param {object} setor     setor do layout (fileiras, primeiro_assento)
 * @param {number} quantidade
 * @param {(id:number)=>boolean} livre
 * @returns {number[]|null}  ids dos assentos, ou null se não houver espaço
 */
export function melhoresJuntos(setor, quantidade, livre) {
  const filas = setor.fileiras.length;
  const filaIdeal = filas * 0.4;
  let melhor = null;
  let id0 = setor.primeiro_assento;
  for (let f = 0; f < filas; f++) {
    const n = setor.fileiras[f];
    let i = 0;
    while (i < n) {
      if (!livre(id0 + i)) { i++; continue; }
      let j = i;
      while (j < n && livre(id0 + j)) j++;           // [i, j) é um trecho livre
      if (j - i >= quantidade) {
        const inicio = Math.min(Math.max(Math.round((n - quantidade) / 2), i), j - quantidade);
        const custo = Math.abs(f - filaIdeal) + (Math.abs(inicio + quantidade / 2 - n / 2) / n) * 8;
        if (!melhor || custo < melhor.custo) melhor = { custo, primeiro: id0 + inicio };
      }
      i = j;
    }
    id0 += n;
  }
  return melhor ? Array.from({ length: quantidade }, (_, k) => melhor.primeiro + k) : null;
}
