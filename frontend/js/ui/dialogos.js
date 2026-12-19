// Janelas: entrar/criar conta, pagamento (simulado) e "meus ingressos".
import { $, h } from "../dom.js";
import { estado } from "../estado.js";
import * as api from "../api.js";
import { dataLonga, mmss, reais } from "../precos.js";

// ---------------------------------------------------------------- conta
let depoisDeEntrar = null;

export function iniciarConta({ aoEntrar }) {
  const dlg = $("dlg-conta");
  const abas = { entrar: $("aba-entrar"), cadastro: $("aba-cadastro") };
  const forms = { entrar: $("form-entrar"), cadastro: $("form-cadastro") };

  const trocar = (qual) => {
    for (const k of Object.keys(abas)) {
      abas[k].setAttribute("aria-selected", String(k === qual));
      forms[k].hidden = k !== qual;
      forms[k].querySelector("[data-erro]").textContent = "";
    }
    $("conta-titulo").textContent = qual === "entrar" ? "Entrar para reservar" : "Criar sua conta";
  };
  abas.entrar.addEventListener("click", () => trocar("entrar"));
  abas.cadastro.addEventListener("click", () => trocar("cadastro"));

  const enviar = (form, chamar) => form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const erro = form.querySelector("[data-erro]");
    const botao = form.querySelector("button[type=submit]");
    erro.textContent = "";
    botao.disabled = true;
    try {
      const dados = Object.fromEntries(new FormData(form));
      const r = await chamar(dados);
      api.sessao.definir(r.access_token);
      const seguir = depoisDeEntrar;   // guarda antes de fechar: o evento "close" limpa a variável
      depoisDeEntrar = null;
      form.reset();
      dlg.close();
      await aoEntrar(r.usuario);
      if (seguir) seguir();
    } catch (err) {
      erro.textContent = err.message;
    } finally {
      botao.disabled = false;
    }
  });
  enviar(forms.entrar, api.entrar);
  enviar(forms.cadastro, api.cadastrar);
  dlg.addEventListener("close", () => { depoisDeEntrar = null; });

  return {
    abrir(seguir) {
      depoisDeEntrar = seguir ?? null;
      trocar("entrar");
      dlg.showModal();
      forms.entrar.elements.email.focus();
    },
  };
}

// ---------------------------------------------------------------- pagamento
let ganchosPagamento = null;

export function iniciarPagamento(ganchos) {
  ganchosPagamento = ganchos;
}

const itemResumo = (i) => h("li", {},
  h("div", {}, i.setor, h("small", {}, `Fila ${i.fila} · Cadeira ${i.numero} · ${i.lote}`)),
  h("strong", {}, reais(i.preco_centavos)));

export function abrirPagamento() {
  const r = estado.reserva;
  if (!r) return;
  const dlg = $("dlg-pagar");
  const caixa = $("pagar-conteudo");
  const erro = h("p", { class: "erro", role: "alert" });
  const pagar = h("button", { type: "button", class: "btn-principal" }, `Pagar ${reais(r.total_centavos)} (simulado)`);
  const cancelar = h("button", { type: "button", class: "btn-perigo" }, "Cancelar reserva");

  pagar.addEventListener("click", async () => {
    pagar.disabled = cancelar.disabled = true;
    erro.textContent = "";
    try {
      const metodo = caixa.querySelector("input[name=metodo]:checked").value;
      const paga = await ganchosPagamento.aoPagar(metodo);
      mostrarSucesso(caixa, paga);
    } catch (e) {
      if (e.status === 410) mostrarExpirada(caixa);
      else { erro.textContent = e.message; pagar.disabled = cancelar.disabled = false; }
    }
  });
  cancelar.addEventListener("click", async () => {
    pagar.disabled = cancelar.disabled = true;
    try { await ganchosPagamento.aoCancelar(); dlg.close(); }
    catch (e) { erro.textContent = e.message; pagar.disabled = cancelar.disabled = false; }
  });

  caixa.replaceChildren(
    h("h2", { id: "pagar-titulo" }, "Confirme seus lugares"),
    h("div", { class: "tempo", id: "pagar-faixa" }, h("span", {}, "Lugares guardados por"), h("b", { id: "pagar-tempo" }, mmss(segundosRestantes()))),
    h("ul", { class: "resumo-pagar" }, r.ingressos.map(itemResumo)),
    h("fieldset", { class: "metodos" },
      h("legend", {}, "Forma de pagamento"),
      h("label", {}, h("input", { type: "radio", name: "metodo", value: "pix", checked: true }), "Pix"),
      h("label", {}, h("input", { type: "radio", name: "metodo", value: "cartao" }), "Cartão")),
    h("p", { class: "aviso-demo" }, "Pagamento simulado: nenhum dado de pagamento é pedido ou guardado, e nada é cobrado."),
    erro,
    h("div", { class: "acoes-pagar" }, pagar, cancelar),
  );
  if (!dlg.open) dlg.showModal();
  pagar.focus();
}

export const segundosRestantes = () => (estado.reserva ? (estado.reserva.prazo - Date.now()) / 1000 : 0);

/** Chamada a cada segundo: mantém os relógios do diálogo e do painel certos. */
export function atualizarRelogios() {
  const s = segundosRestantes();
  const texto = mmss(s);
  const dialogo = document.getElementById("pagar-tempo");
  if (dialogo) {
    dialogo.textContent = texto;
    document.getElementById("pagar-faixa")?.classList.toggle("acabando", s < 60);
  }
  const banner = document.getElementById("aviso-tempo");
  if (banner) banner.textContent = texto;
}

function mostrarSucesso(caixa, paga) {
  caixa.replaceChildren(h("div", { class: "sucesso" },
    h("div", { class: "selo", "aria-hidden": "true" }, "✓"),
    h("h2", { id: "pagar-titulo" }, "Compra confirmada"),
    h("p", {}, `Reserva ${paga.codigo} · ${reais(paga.total_centavos)} (pagamento simulado)`),
    paga.ingressos.map((i) => h("div", { class: "ingresso-card" },
      h("div", { class: "corpo" }, h("strong", {}, i.setor), h("small", {}, `Fila ${i.fila} · Cadeira ${i.numero} · ${i.lote}`)),
      h("div", { class: "canhoto" }, h("code", {}, i.codigo), h("small", {}, reais(i.preco_centavos))))),
    h("div", { class: "acoes-pagar" },
      h("button", { type: "button", class: "btn-principal", onClick: () => { $("dlg-pagar").close(); ganchosPagamento.aoVerLugar(paga.ingressos[0].assento_id); } }, "Ver o campo do meu lugar"),
      h("button", { type: "button", class: "btn-sec", onClick: () => $("dlg-pagar").close() }, "Fechar"))));
}

function mostrarExpirada(caixa) {
  caixa.replaceChildren(h("div", { class: "sucesso" },
    h("h2", { id: "pagar-titulo" }, "O tempo acabou"),
    h("p", {}, "Os lugares voltaram para o mapa. Escolha de novo, se ainda estiverem livres."),
    h("div", { class: "acoes-pagar" }, h("button", { type: "button", class: "btn-principal", onClick: () => $("dlg-pagar").close() }, "Escolher de novo"))));
  ganchosPagamento.aoExpirar();
}

export function mostrarReservaExpirada() {
  if ($("dlg-pagar").open && estado.reserva === null) mostrarExpirada($("pagar-conteudo"));
}

// ---------------------------------------------------------------- meus ingressos
export async function abrirMeus({ aoVer }) {
  const dlg = $("dlg-meus");
  const caixa = $("meus-conteudo");
  caixa.replaceChildren(h("p", {}, "Carregando…"));
  dlg.showModal();
  try {
    const compras = await api.meusIngressos();
    if (!compras.length) {
      caixa.replaceChildren(h("p", { class: "vazio" }, "Você ainda não comprou ingressos. Escolha um lugar no estádio para começar."));
      return;
    }
    caixa.replaceChildren(...compras.map((c) => h("section", { class: "compra-grupo" },
      h("h3", {}, c.evento.titulo),
      h("p", {}, `${dataLonga(c.evento.data_hora)} · reserva ${c.codigo}`),
      c.ingressos.map((i) => h("div", { class: "ingresso-card" },
        h("div", { class: "corpo" }, h("strong", {}, i.setor), h("small", {}, `Fila ${i.fila} · Cadeira ${i.numero} · ${i.lote} · ${reais(i.preco_centavos)}`)),
        h("div", { class: "canhoto" }, h("code", {}, i.codigo),
          h("button", { type: "button", class: "btn-sec", onClick: () => { dlg.close(); aoVer(c.evento.id, i.assento_id); } }, "Ver do lugar")))))));
  } catch (e) {
    caixa.replaceChildren(h("p", { class: "erro" }, e.message));
  }
}
