// Orquestra a tela: liga o estádio 3D, o painel, o login e as chamadas à API.
import { Estadio } from "./estadio/estadio.js";
import * as api from "./api.js";
import { $, h } from "./dom.js";
import { estado, aoMudar, emitir } from "./estado.js";
import { precoComLote, reais, situacaoDoLote } from "./precos.js";
import { melhoresJuntos } from "./juntos.js";
import { aviso } from "./ui/avisos.js";
import { categoria, estimar, montarPainel } from "./ui/painel.js";
import {
  abrirMeus, abrirPagamento, atualizarRelogios, iniciarConta, iniciarPagamento, mostrarReservaExpirada,
} from "./ui/dialogos.js";

const MAXIMO_POR_COMPRA = 6;
let estadio;
let painel;
let conta;

// ------------------------------------------------------------------ início
async function iniciar() {
  const texto = $("carregando-texto");
  try {
    const [layout, eventos] = await Promise.all([api.layout(), api.eventos()]);
    estado.layout = layout;
    estado.eventos = eventos;
  } catch (e) {
    texto.textContent = e.message;
    return;
  }

  try {
    estadio = new Estadio($("palco"), estado.layout, {
      aoClicarAssento: clicouNoAssento,
      aoPassarSobre: mostrarDica,
      aoMudarModo,
      aoEscolherSetor: (i) => estadio.irParaSetor(i),
      rotulos: $("rotulos"),
    });
  } catch (e) {
    console.error(e);
    texto.textContent = "Este navegador não conseguiu iniciar o 3D (WebGL). Ative a aceleração de hardware ou tente outro navegador.";
    return;
  }

  painel = montarPainel(estadio, { aoRemover: alternarAssento });
  conta = iniciarConta({ aoEntrar: entrou });
  iniciarPagamento({ aoPagar, aoCancelar, aoExpirar, aoVerLugar: (id) => estadio.verDoAssento(id) });
  ligarControles();
  aoMudar(() => { painel.render(); atualizarBotaoAssento(); ajustarMargens(); });

  if (api.sessao.logada()) {
    try { estado.usuario = await api.eu(); } catch { /* token vencido: segue como visitante */ }
  }
  atualizarConta();

  $("evento").replaceChildren(...estado.eventos.map((e) => h("option", { value: e.id }, e.titulo)));
  const pedido = Number(new URLSearchParams(location.search).get("evento"));
  await trocarEvento(estado.eventos.some((e) => e.id === pedido) ? pedido : estado.eventos[0].id);

  if (new URLSearchParams(location.search).has("teste")) window.__arena = { estadio, estado };
  $("carregando").classList.add("pronto");
  setInterval(tick, 1000);
  setInterval(() => { if (!document.hidden) atualizarOcupacao(); }, 10000);
}

// ------------------------------------------------------------------ evento e ocupação
async function trocarEvento(id) {
  estado.eventoId = id;
  $("evento").value = String(id);
  estado.selecionados = [];
  estado.reserva = null;
  if (estadio.modo === "assento") estadio.irParaOrbita();
  try {
    estado.evento = await api.evento(id);
    await atualizarOcupacao();
    await restaurarReserva();
  } catch (e) {
    aviso(e.message, "erro");
  }
  aplicarSelecao();
}

async function atualizarOcupacao() {
  const id = estado.eventoId;
  try {
    const d = await api.ocupacao(id);
    if (id !== estado.eventoId) return;              // a pessoa trocou de jogo no meio
    estado.ocupados = new Set(d.ocupados);
    estado.vendidos = d.vendidos;
    estado.evento = { ...estado.evento, vendidos: d.vendidos, esgotado: d.esgotado, lote_atual: d.lote_atual };
    estadio.definirOcupados(d.ocupados);

    const meus = idsMeus();
    const perdidos = estado.selecionados.filter((a) => estado.ocupados.has(a) && !meus.has(a));
    if (perdidos.length) {
      estado.selecionados = estado.selecionados.filter((a) => !perdidos.includes(a));
      aviso(perdidos.length === 1 ? "Um dos seus lugares acabou de ser vendido e saiu da sua escolha." : `${perdidos.length} dos seus lugares acabaram de ser vendidos e saíram da sua escolha.`, "erro");
      estadio.definirSelecionados(estado.selecionados);
    }
    emitir();
  } catch { /* falha de rede momentânea: tenta de novo no próximo ciclo */ }
}

const idsMeus = () => new Set(estado.reserva ? estado.reserva.ingressos.map((i) => i.assento_id) : []);

async function restaurarReserva() {
  if (!estado.usuario || estado.selecionados.length) return;
  try {
    const { reserva } = await api.reservaAtiva(estado.eventoId);
    if (reserva) definirReserva(reserva);
  } catch { /* sem reserva para recuperar */ }
}

// ------------------------------------------------------------------ escolha de lugares
function aplicarSelecao() {
  estadio.definirSelecionados(estado.selecionados);
  emitir();
}

const DISTANCIA_MAXIMA_PARA_ESCOLHER = 150; // metros

/** De longe a cadeira tem 2 pixels: o primeiro clique aproxima o setor, o segundo escolhe. */
function clicouNoAssento(id) {
  const distancia = estadio.camera.position.distanceTo(estadio.posicaoAssento(id));
  if (estadio.modo !== "assento" && distancia > DISTANCIA_MAXIMA_PARA_ESCOLHER) {
    estadio.irParaSetor(estadio.infoAssento(id).indice);
    return;
  }
  alternarAssento(id);
}

function alternarAssento(id) {
  const posicao = estado.selecionados.indexOf(id);
  if (posicao >= 0) {
    estado.selecionados.splice(posicao, 1);
  } else if (estado.ocupados.has(id) && !idsMeus().has(id)) {
    aviso("Este lugar não está disponível.", "erro");
    return;
  } else if (estado.selecionados.length >= MAXIMO_POR_COMPRA) {
    aviso(`Você pode escolher até ${MAXIMO_POR_COMPRA} lugares por compra.`, "erro");
    return;
  } else {
    estado.selecionados.push(id);
  }
  aplicarSelecao();
}

function atualizarBotaoAssento() {
  $("modo-assento").disabled = estado.selecionados.length === 0 && estadio.modo !== "assento";
}

function precoParaMostrar(id) {
  const { itens } = estimar(estadio);
  const escolhido = itens.find((i) => i.id === id);
  if (escolhido) return escolhido.preco;
  const sit = situacaoDoLote(estado.evento.lotes, estado.vendidos);
  return precoComLote(categoria(estadio.infoAssento(id).setor.categoria).preco_base_centavos, sit.lote);
}

function mostrarDica(id, x, y) {
  const el = $("dica");
  if (!id) { el.hidden = true; return; }
  const info = estadio.infoAssento(id);
  const cat = categoria(info.setor.categoria);
  const indisponivel = estado.ocupados.has(id) && !idsMeus().has(id);
  const sit = situacaoDoLote(estado.evento.lotes, estado.vendidos);
  el.replaceChildren(
    h("strong", {}, info.setor.nome),
    h("span", {}, `Fila ${info.fila} · Cadeira ${info.numero}`),
    indisponivel
      ? h("span", { class: "indisponivel" }, "Indisponível")
      : h("span", {}, h("b", {}, reais(precoParaMostrar(id))), ` · ${cat.nome} · ${sit.lote.nome}`),
  );
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  el.style.transform = x > innerWidth - 300 ? "translate(calc(-100% - 14px), 14px)" : "translate(14px, 14px)";
  el.hidden = false;
}

// ------------------------------------------------------------------ modos de visão
function aoMudarModo(modo, id) {
  document.querySelectorAll(".modos [data-modo]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.modo === modo)));
  document.body.classList.toggle("modo-assento-ativo", modo === "assento");
  $("barra-assento").hidden = modo !== "assento";
  document.querySelector(".modos").hidden = modo === "assento";
  $("dica").hidden = true;
  estado.assentoVisto = modo === "assento" ? id : null;
  if (modo === "assento") desenharBarraAssento(id);
  atualizarBotaoAssento();
  ajustarMargens();
}

const candidatos = (id) => (estado.selecionados.includes(id) ? estado.selecionados : [id]);

function desenharBarraAssento(id) {
  const info = estadio.infoAssento(id);
  $("assento-nome").textContent = `${info.setor.nome} · Fila ${info.fila} · Cadeira ${info.numero}`;
  $("assento-preco").textContent = reais(precoParaMostrar(id));
  const varios = candidatos(id).length > 1;
  $("assento-anterior").hidden = $("assento-proximo").hidden = !varios;
}

function andarPeloAssento(passo) {
  const lista = candidatos(estado.assentoVisto);
  const proximo = lista[(lista.indexOf(estado.assentoVisto) + passo + lista.length) % lista.length];
  estadio.verDoAssento(proximo);
}

function ajustarMargens() {
  if (!estadio) return;
  const larga = matchMedia("(min-width: 900px)").matches;
  if (larga) estadio.definirMargens(376, 0);
  else if (document.body.classList.contains("modo-assento-ativo")) estadio.definirMargens(0, 0);
  else estadio.definirMargens(0, Math.min($("painel").offsetHeight, innerHeight * 0.46));
}

// ------------------------------------------------------------------ conta
const primeiroNome = () => estado.usuario.nome.split(" ")[0];

function atualizarConta() {
  $("btn-conta").textContent = estado.usuario ? primeiroNome() : "Entrar";
  $("btn-conta").setAttribute("aria-expanded", "false");
  $("menu-conta").hidden = true;
}

async function entrou(usuario) {
  estado.usuario = usuario;
  atualizarConta();
  aviso(`Olá, ${primeiroNome()}!`, "ok");
  await restaurarReserva();
  aplicarSelecao();
}

function sair() {
  api.sessao.limpar();
  estado.usuario = null;
  estado.reserva = null;
  atualizarConta();
  aviso("Você saiu da conta.");
  emitir();
}

// ------------------------------------------------------------------ reserva e pagamento
function definirReserva(r) {
  estado.reserva = { ...r, prazo: Date.now() + r.segundos_restantes * 1000 };
  estado.selecionados = r.ingressos.map((i) => i.assento_id);
  aplicarSelecao();
}

async function reservar() {
  if (!estado.selecionados.length) return;
  if (!estado.usuario) { conta.abrir(reservar); return; }
  $("btn-reservar").disabled = true;
  try {
    definirReserva(await api.reservar(estado.eventoId, [...estado.selecionados]));
    await atualizarOcupacao();
    abrirPagamento();
  } catch (e) {
    const indisponiveis = e.dados?.indisponiveis ?? [];
    if (e.status === 409 && indisponiveis.length) {
      estado.selecionados = estado.selecionados.filter((id) => !indisponiveis.includes(id));
      await atualizarOcupacao();
      aplicarSelecao();
    }
    aviso(e.message, "erro");
  } finally {
    emitir();
  }
}

async function aoPagar(metodo) {
  const paga = await api.pagar(estado.reserva.codigo, metodo);
  estado.reserva = null;
  estado.selecionados = [];
  aplicarSelecao();
  await atualizarOcupacao();
  aviso("Compra confirmada!", "ok");
  return paga;
}

async function aoCancelar() {
  await api.cancelar(estado.reserva.codigo);
  estado.reserva = null;
  aplicarSelecao();
  await atualizarOcupacao();
  aviso("Reserva cancelada. Os lugares foram liberados.");
}

function aoExpirar() {
  if (!estado.reserva && !estado.selecionados.length) return;
  estado.reserva = null;
  atualizarOcupacao();
  emitir();
}

function tick() {
  if (!estado.reserva) return;
  if (Date.now() >= estado.reserva.prazo) {
    estado.reserva = null;
    aviso("O tempo da reserva acabou. Os lugares foram liberados.", "erro");
    mostrarReservaExpirada();
    atualizarOcupacao();
    emitir();
    return;
  }
  atualizarRelogios();
}

async function verIngresso(eventoId, assentoId) {
  if (eventoId !== estado.eventoId) await trocarEvento(eventoId);
  estadio.verDoAssento(assentoId);
}

// ------------------------------------------------------------------ controles da página
function ligarControles() {
  $("evento").addEventListener("change", (e) => trocarEvento(Number(e.target.value)));

  document.querySelectorAll(".modos [data-modo]").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.modo === "orbita") estadio.irParaOrbita();
    else if (b.dataset.modo === "planta") estadio.irParaPlanta();
    else if (estado.selecionados.length) estadio.verDoAssento(estado.selecionados[estado.selecionados.length - 1]);
  }));
  $("assento-trocar").addEventListener("click", () => estadio.irParaOrbita());
  $("assento-anterior").addEventListener("click", () => andarPeloAssento(-1));
  $("assento-proximo").addEventListener("click", () => andarPeloAssento(1));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && estadio.modo === "assento" && !document.querySelector("dialog[open]")) estadio.irParaOrbita();
  });

  $("btn-reservar").addEventListener("click", reservar);
  $("btn-continuar").addEventListener("click", abrirPagamento);

  $("juntos-setor").addEventListener("change", (e) => estadio.irParaSetor(Number(e.target.value)));
  $("form-juntos").addEventListener("submit", (e) => {
    e.preventDefault();
    const indice = Number($("juntos-setor").value);
    const quantidade = Number($("juntos-qtd").value);
    const setor = estado.layout.setores[indice];
    const meus = idsMeus();
    const ids = melhoresJuntos(setor, quantidade, (id) => !estado.ocupados.has(id) || meus.has(id));
    if (!ids) { aviso(`Não há ${quantidade} lugares juntos livres em ${setor.nome}.`, "erro"); return; }
    estado.selecionados = ids;
    aplicarSelecao();
    estadio.irParaSetor(indice);
    aviso(`${quantidade} ${quantidade === 1 ? "lugar escolhido" : "lugares juntos escolhidos"} em ${setor.nome}.`, "ok");
  });

  $("btn-conta").addEventListener("click", () => {
    if (!estado.usuario) { conta.abrir(); return; }
    const menu = $("menu-conta");
    menu.hidden = !menu.hidden;
    $("btn-conta").setAttribute("aria-expanded", String(!menu.hidden));
  });
  $("menu-ingressos").addEventListener("click", () => { $("menu-conta").hidden = true; abrirMeus({ aoVer: verIngresso }); });
  $("menu-sair").addEventListener("click", sair);
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".conta")) $("menu-conta").hidden = true;
  });
  window.addEventListener("arena:sessao-expirou", () => {
    estado.usuario = null;
    estado.reserva = null;
    atualizarConta();
    aviso("Sua sessão expirou. Entre novamente.", "erro");
    emitir();
  });
  addEventListener("resize", ajustarMargens);
}

iniciar();
