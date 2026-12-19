// Painel lateral (o "ingresso"): jogo, lote, lugares escolhidos, total e legenda.
import { $, h } from "../dom.js";
import { estado } from "../estado.js";
import { dataLonga, loteDaPosicao, precoComLote, reais, situacaoDoLote } from "../precos.js";

export const categoria = (id) => estado.layout.categorias.find((c) => c.id === id);
const numero = (n) => n.toLocaleString("pt-BR");

/** Estimativa do que cada lugar escolhido vai custar com os lotes de agora. */
export function estimar(estadio) {
  const ev = estado.evento;
  if (!ev) return { itens: [], total: 0 };
  const meus = estado.reserva ? estado.reserva.ingressos.length : 0;
  const base = estado.vendidos - meus;           // os meus lugares já segurados não contam duas vezes
  const itens = estado.selecionados.map((id, k) => {
    const info = estadio.infoAssento(id);
    const cat = categoria(info.setor.categoria);
    const lote = loteDaPosicao(ev.lotes, base + k + 1);
    return { id, info, cat, lote, preco: precoComLote(cat.preco_base_centavos, lote) };
  });
  return { itens, total: itens.reduce((soma, i) => soma + i.preco, 0) };
}

function livresPorSetor(estadio) {
  const livres = estado.layout.setores.map((s) => s.total);
  for (const id of estado.ocupados) livres[estadio.setorDoAssento[id]]--;
  return livres;
}

export function montarPainel(estadio, { aoRemover }) {
  const seletor = $("juntos-setor");
  estado.layout.setores.forEach((_, i) => seletor.append(h("option", { value: i })));

  function renderJogo() {
    const ev = estado.evento;
    $("jogo-data").textContent = dataLonga(ev.data_hora);
    $("jogo-titulo").textContent = ev.titulo;
    $("jogo-local").textContent = ev.local;
    const sit = situacaoDoLote(ev.lotes, estado.vendidos);
    $("lote-nome").textContent = ev.esgotado ? "Esgotado" : sit.lote.nome;
    $("lote-barra").style.width = `${Math.round((ev.esgotado || sit.restantes === 0 ? 1 : 1 - sit.restantes / sit.lote.quantidade) * 100)}%`;
    $("lote-aviso").textContent = ev.esgotado ? "Sem lugares" : sit.proximo
      ? `Faltam ${numero(sit.restantes)} para o ${sit.proximo.nome} (preço sobe ${Math.round((sit.proximo.multiplicador_pct / sit.lote.multiplicador_pct - 1) * 100)}%)`
      : `Último lote: ${numero(sit.restantes)} restantes`;
  }

  function renderLugares() {
    const { itens, total } = estimar(estadio);
    const lista = $("lista-lugares");
    lista.replaceChildren(...itens.map((i) => h("li", {},
      h("div", { class: "lugar-nome" },
        h("span", { class: "sw", style: `--cor:${i.cat.cor}` }), i.info.setor.nome,
        h("small", {}, `Fila ${i.info.fila} · Cadeira ${i.info.numero} · ${i.lote.nome}`)),
      h("span", { class: "lugar-preco" }, reais(i.preco)),
      h("button", { type: "button", class: "btn-x", "aria-label": `Remover ${i.info.setor.nome}, fila ${i.info.fila}, cadeira ${i.info.numero}`, onClick: () => aoRemover(i.id) }, "×"),
    )));
    $("vazio-lugares").hidden = itens.length > 0;
    $("total").textContent = reais(total);
    const botao = $("btn-reservar");
    const esgotado = estado.evento.esgotado;
    botao.disabled = itens.length === 0 || esgotado;
    botao.textContent = esgotado ? "Evento esgotado" : itens.length === 0 ? "Escolha seus lugares"
      : `Reservar ${itens.length} ${itens.length === 1 ? "lugar" : "lugares"}`;
    $("nota-reserva").textContent = itens.length ? "Os lugares ficam guardados por 5 minutos enquanto você paga." : "";
    $("aviso-reserva").hidden = !estado.reserva;
  }

  function renderLegenda() {
    const sit = situacaoDoLote(estado.evento.lotes, estado.vendidos);
    const cats = estado.layout.categorias.map((c) => h("li", { style: `--cor:${c.cor}` },
      h("span", { class: "sw" }),
      h("div", {}, c.nome, h("small", {}, `a partir de ${reais(precoComLote(c.preco_base_centavos, sit.lote))}`))));
    cats.push(
      h("li", { class: "estado", style: "--cor:#FFC247" }, h("span", { class: "sw" }), h("div", {}, "Sua escolha")),
      h("li", { class: "estado", style: "--cor:#343b4a" }, h("span", { class: "sw" }), h("div", {}, "Indisponível")),
    );
    $("legenda").replaceChildren(...cats);
  }

  function renderSetores() {
    const livres = livresPorSetor(estadio);
    const sit = situacaoDoLote(estado.evento.lotes, estado.vendidos);
    [...seletor.options].forEach((op, i) => {
      const s = estado.layout.setores[i];
      const preco = precoComLote(categoria(s.categoria).preco_base_centavos, sit.lote);
      op.textContent = `${s.nome}: ${numero(livres[i])} livres, ${reais(preco)}`;
      op.disabled = livres[i] === 0;
    });
  }

  return {
    render() {
      if (!estado.evento) return;
      renderJogo();
      renderLugares();
      renderLegenda();
      renderSetores();
    },
  };
}
