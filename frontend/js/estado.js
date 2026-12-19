// Estado compartilhado da tela. Quem muda algo chama emitir() e o painel se redesenha.
export const estado = {
  layout: null,
  eventos: [],
  eventoId: null,
  evento: null,          // resumo do evento atual (inclui lotes e lote_atual)
  ocupados: new Set(),   // assentos vendidos ou segurados por alguém (inclui os meus)
  vendidos: 0,
  selecionados: [],      // ids na ordem em que foram escolhidos (máximo 6)
  usuario: null,
  reserva: null,         // reserva ativa da pessoa neste evento
  assentoVisto: null,    // id da cadeira em que a câmera está
};

const ouvintes = [];
export const aoMudar = (fn) => ouvintes.push(fn);
export const emitir = () => ouvintes.forEach((fn) => fn());
