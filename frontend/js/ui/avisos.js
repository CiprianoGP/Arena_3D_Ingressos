import { $, h } from "../dom.js";

/** Mensagem curta no topo da tela. tipo: "info" | "ok" | "erro". */
export function aviso(texto, tipo = "info") {
  const el = h("div", { class: `aviso ${tipo === "erro" ? "erro-aviso" : tipo === "ok" ? "ok" : ""}`, role: tipo === "erro" ? "alert" : "status" }, texto);
  $("avisos").append(el);
  setTimeout(() => el.remove(), tipo === "erro" ? 6000 : 3800);
}
