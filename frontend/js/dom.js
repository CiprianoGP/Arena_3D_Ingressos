// Pequenos atalhos para montar elementos sem repetir document.createElement.
export const $ = (id) => document.getElementById(id);

export function h(tag, atributos = {}, ...filhos) {
  const el = document.createElement(tag);
  for (const [chave, valor] of Object.entries(atributos)) {
    if (valor == null || valor === false) continue;
    if (chave === "class") el.className = valor;
    else if (chave.startsWith("on") && typeof valor === "function") el.addEventListener(chave.slice(2).toLowerCase(), valor);
    else el.setAttribute(chave, valor === true ? "" : valor);
  }
  for (const filho of filhos.flat()) if (filho != null && filho !== false) el.append(filho);
  return el;
}
