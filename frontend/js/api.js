// Toda a conversa com o servidor passa por aqui.
const CHAVE = "arena.token";

function ler() { try { return localStorage.getItem(CHAVE); } catch { return null; } }
let token = ler();

export const sessao = {
  logada: () => !!token,
  definir(novo) { token = novo; try { localStorage.setItem(CHAVE, novo); } catch { /* modo privado */ } },
  limpar() { token = null; try { localStorage.removeItem(CHAVE); } catch { /* modo privado */ } },
};

export class ErroApi extends Error {
  constructor(status, mensagem, dados = null) { super(mensagem); this.status = status; this.dados = dados; }
}

async function chamar(metodo, caminho, corpo) {
  const cabecalhos = {};
  if (corpo !== undefined) cabecalhos["Content-Type"] = "application/json";
  if (token) cabecalhos.Authorization = `Bearer ${token}`;
  let resposta;
  try {
    resposta = await fetch(`/api${caminho}`, { method: metodo, headers: cabecalhos, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
  } catch {
    throw new ErroApi(0, "Sem conexão com o servidor. Confira se ele está rodando.");
  }
  let dados = null;
  try { dados = await resposta.json(); } catch { /* resposta sem corpo */ }
  if (!resposta.ok) {
    if (resposta.status === 401 && token) {
      sessao.limpar();
      window.dispatchEvent(new Event("arena:sessao-expirou"));
    }
    throw new ErroApi(resposta.status, typeof dados?.detail === "string" ? dados.detail : "Algo deu errado. Tente de novo.", dados);
  }
  return dados;
}

export const layout = () => chamar("GET", "/estadio/layout");
export const eventos = () => chamar("GET", "/eventos");
export const evento = (id) => chamar("GET", `/eventos/${id}`);
export const ocupacao = (id) => chamar("GET", `/eventos/${id}/ocupacao`);
export const cadastrar = (dados) => chamar("POST", "/auth/cadastro", dados);
export const entrar = (dados) => chamar("POST", "/auth/entrar", dados);
export const eu = () => chamar("GET", "/auth/eu");
export const reservar = (eventoId, assentos) => chamar("POST", "/reservas", { evento_id: eventoId, assentos });
export const reservaAtiva = (eventoId) => chamar("GET", `/reservas/ativa?evento_id=${eventoId}`);
export const pagar = (codigo, metodo) => chamar("POST", `/reservas/${codigo}/pagar`, { metodo });
export const cancelar = (codigo) => chamar("DELETE", `/reservas/${codigo}`);
export const meusIngressos = () => chamar("GET", "/meus-ingressos");
