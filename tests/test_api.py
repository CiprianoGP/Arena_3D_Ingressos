"""Testes da API de ingressos.

Rodar: python -m pytest -q
"""
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app import layout
from app.config import SEGREDO
from app.db import SessaoEscrita
from app.main import app
from app.models import Assento, Evento, Ingresso, Lote, Reserva, agora
from app.servicos import lote_atual, lote_da_posicao
from tests.conftest import cadastrar


# ---------------------------------------------------------------- helpers
def livres(cliente, evento_id, quantidade=1, a_partir_de=1):
    """Primeiros `quantidade` assentos livres do evento (de qualquer setor)."""
    ocupados = set(cliente.get(f"/api/eventos/{evento_id}/ocupacao").json()["ocupados"])
    achados = []
    for i in range(a_partir_de, layout.TOTAL_ASSENTOS + 1):
        if i not in ocupados:
            achados.append(i)
            if len(achados) == quantidade:
                return achados
    raise AssertionError("sem assentos livres")


def reservar(cliente, pessoa, evento_id, assentos, **extra):
    return cliente.post("/api/reservas", headers=pessoa["cab"],
                        json=dict(evento_id=evento_id, assentos=assentos, **extra))


def criar_evento_pequeno(lotes):
    """Evento novo, sem vendas, com lotes pequenos para testar a virada de lote."""
    with SessaoEscrita() as db:
        evento = Evento(titulo="Evento de teste", casa="A", visitante="B",
                        data_hora=agora() + timedelta(days=10), local="Arena")
        db.add(evento)
        db.flush()
        for ordem, (pct, qtd) in enumerate(lotes, start=1):
            db.add(Lote(evento_id=evento.id, ordem=ordem, nome=f"{ordem}º lote",
                        multiplicador_pct=pct, quantidade=qtd))
        db.commit()
        return evento.id


# ---------------------------------------------------------------- estádio
def test_layout_tem_ids_continuos_e_bate_com_o_banco(cliente):
    dados = cliente.get("/api/estadio/layout").json()
    setores = dados["setores"]
    assert len(setores) == 24
    esperado = 1
    for s in setores:
        assert s["primeiro_assento"] == esperado
        assert s["total"] == sum(s["fileiras"])
        esperado += s["total"]
    assert dados["total_assentos"] == esperado - 1
    with SessaoEscrita() as db:
        assert db.scalar(select(func.count(Assento.id))) == dados["total_assentos"]
        # o último assento do primeiro setor tem a fila e o número esperados
        s0 = setores[0]
        ultimo = db.get(Assento, s0["primeiro_assento"] + s0["total"] - 1)
        assert (ultimo.fila, ultimo.numero) == (len(s0["fileiras"]), s0["fileiras"][-1])


def test_eventos_e_lote_atual(cliente):
    eventos = cliente.get("/api/eventos").json()
    assert [e["lote_atual"]["ordem"] for e in eventos] == [3, 2, 1]
    for e in eventos:
        oc = cliente.get(f"/api/eventos/{e['id']}/ocupacao").json()
        assert e["vendidos"] == oc["vendidos"] == len(oc["ocupados"])
        assert e["lote_atual"]["restantes"] > 0
    assert cliente.get("/api/eventos/9999").status_code == 404


def test_funcoes_de_lote_sem_banco():
    class L:  # imita um Lote
        def __init__(self, ordem, pct, qtd):
            self.ordem, self.nome, self.multiplicador_pct, self.quantidade = ordem, f"{ordem}º", pct, qtd
    lotes = [L(1, 100, 3), L(2, 120, 2), L(3, 150, 10)]
    assert [lote_da_posicao(lotes, p).ordem for p in (1, 3, 4, 5, 6, 15)] == [1, 1, 2, 2, 3, 3]
    assert lote_atual(lotes, 0)["restantes"] == 3
    assert lote_atual(lotes, 3)["ordem"] == 2 and lote_atual(lotes, 3)["restantes"] == 2
    assert lote_atual(lotes, 15)["restantes"] == 0


# ---------------------------------------------------------------- conta
def test_cadastro_login_e_eu(cliente):
    p = cadastrar(cliente)
    r = cliente.post("/api/auth/entrar", json=dict(email=p["email"].upper(), senha=p["senha"]))
    assert r.status_code == 200
    token = r.json()["access_token"]
    eu = cliente.get("/api/auth/eu", headers={"Authorization": f"Bearer {token}"})
    assert eu.status_code == 200 and eu.json()["email"] == p["email"]
    assert "senha" not in r.text and "hash" not in r.text


def test_cadastro_invalido_e_duplicado(cliente, pessoa):
    base = dict(nome="Fulano", email="x@y.dev", senha="12345678")
    assert cliente.post("/api/auth/cadastro", json={**base, "senha": "curta"}).status_code == 422
    assert cliente.post("/api/auth/cadastro", json={**base, "email": "sem-arroba"}).status_code == 422
    assert cliente.post("/api/auth/cadastro", json={**base, "nome": " "}).status_code == 422
    repetido = cliente.post("/api/auth/cadastro", json={**base, "email": pessoa["email"]})
    assert repetido.status_code == 409


def test_login_errado_nao_revela_se_o_email_existe(cliente, pessoa):
    errada = cliente.post("/api/auth/entrar", json=dict(email=pessoa["email"], senha="outra-senha"))
    inexistente = cliente.post("/api/auth/entrar", json=dict(email="nao@existe.dev", senha="outra-senha"))
    assert errada.status_code == inexistente.status_code == 401
    assert errada.json() == inexistente.json()


def test_usuario_da_bilheteria_nao_faz_login(cliente):
    r = cliente.post("/api/auth/entrar", json=dict(email="bilheteria@arena.invalid", senha="!"))
    assert r.status_code == 401


def test_token_invalido_adulterado_ou_sem_assinatura(cliente, pessoa):
    assert cliente.get("/api/auth/eu").status_code == 401
    assert cliente.get("/api/auth/eu", headers={"Authorization": "Bearer lixo"}).status_code == 401
    # assinado com outra chave
    falso = jwt.encode({"sub": str(pessoa["id"])}, "outra-chave-com-mais-de-32-bytes-para-teste", algorithm="HS256")
    assert cliente.get("/api/auth/eu", headers={"Authorization": f"Bearer {falso}"}).status_code == 401
    # "alg: none" (sem assinatura) precisa ser recusado
    sem_assinatura = jwt.encode({"sub": str(pessoa["id"])}, None, algorithm="none")
    assert cliente.get("/api/auth/eu", headers={"Authorization": f"Bearer {sem_assinatura}"}).status_code == 401
    # expirado
    expirado = jwt.encode({"sub": str(pessoa["id"]), "exp": agora() - timedelta(hours=1)}, SEGREDO, algorithm="HS256")
    assert cliente.get("/api/auth/eu", headers={"Authorization": f"Bearer {expirado}"}).status_code == 401


# ---------------------------------------------------------------- reservas
def test_reservar_exige_login(cliente):
    r = cliente.post("/api/reservas", json=dict(evento_id=3, assentos=[1]))
    assert r.status_code == 401


def test_preco_vem_do_servidor_e_segue_categoria_e_lote(cliente, pessoa):
    # Evento 3 está no 1º lote (100%). Pego um assento Premium e um Popular livres.
    premium = next(s for s in layout.SETORES if s["categoria"] == "premium")
    popular = next(s for s in layout.SETORES if s["categoria"] == "popular")
    a_premium = livres(cliente, 3, 1, premium["primeiro_assento"])[0]
    a_popular = livres(cliente, 3, 1, popular["primeiro_assento"])[0]
    lote_antes = cliente.get("/api/eventos/3").json()["lote_atual"]
    assert lote_antes["ordem"] == 1
    # o cliente tenta mandar o preço: tem de ser ignorado
    r = reservar(cliente, pessoa, 3, [a_premium, a_popular], preco_centavos=1, total_centavos=1)
    assert r.status_code == 201, r.text
    dados = r.json()
    precos = {i["assento_id"]: i["preco_centavos"] for i in dados["ingressos"]}
    assert precos[a_premium] == 38000 and precos[a_popular] == 9000
    assert dados["total_centavos"] == 47000 and dados["status"] == "ATIVA"
    assert 0 < dados["segundos_restantes"] <= 300
    # os assentos passam a aparecer como ocupados
    ocupados = set(cliente.get("/api/eventos/3/ocupacao").json()["ocupados"])
    assert {a_premium, a_popular} <= ocupados


def test_virada_de_lote_dentro_da_mesma_compra(cliente, pessoa):
    evento_id = criar_evento_pequeno([(100, 2), (150, 2), (200, 1000)])
    popular = next(s for s in layout.SETORES if s["categoria"] == "popular")
    ids = list(range(popular["primeiro_assento"], popular["primeiro_assento"] + 5))
    r = reservar(cliente, pessoa, evento_id, ids)
    assert r.status_code == 201, r.text
    por_assento = {i["assento_id"]: (i["lote"], i["preco_centavos"]) for i in r.json()["ingressos"]}
    esperado = [("1º lote", 9000), ("1º lote", 9000), ("2º lote", 13500), ("2º lote", 13500), ("3º lote", 18000)]
    assert [por_assento[i] for i in ids] == esperado
    assert r.json()["total_centavos"] == sum(p for _, p in esperado)
    ev = cliente.get(f"/api/eventos/{evento_id}").json()
    assert ev["vendidos"] == 5 and ev["lote_atual"]["ordem"] == 3


def test_assento_ocupado_da_409_com_a_lista_de_indisponiveis(cliente, pessoa, outra_pessoa):
    a, b = livres(cliente, 2, 2)
    assert reservar(cliente, pessoa, 2, [a]).status_code == 201
    r = reservar(cliente, outra_pessoa, 2, [a, b])
    assert r.status_code == 409
    assert r.json()["indisponiveis"] == [a]
    # e o outro assento continua livre (a compra inteira foi recusada)
    assert b not in cliente.get("/api/eventos/2/ocupacao").json()["ocupados"]


def test_assento_vendido_na_semente_tambem_e_recusado(cliente, pessoa):
    ocupado = cliente.get("/api/eventos/1/ocupacao").json()["ocupados"][0]
    r = reservar(cliente, pessoa, 1, [ocupado])
    assert r.status_code == 409 and r.json()["indisponiveis"] == [ocupado]


def test_validacoes_da_reserva(cliente, pessoa):
    assert reservar(cliente, pessoa, 3, []).status_code == 422
    assert reservar(cliente, pessoa, 3, list(range(1, 8))).status_code == 422       # mais de 6
    assert reservar(cliente, pessoa, 3, [5, 5]).status_code == 422                  # repetido
    assert reservar(cliente, pessoa, 3, [layout.TOTAL_ASSENTOS + 10]).status_code == 404
    assert reservar(cliente, pessoa, 9999, [1]).status_code == 404
    assert reservar(cliente, pessoa, 3, ["a"]).status_code == 422


def test_evento_que_ja_passou_nao_vende(cliente, pessoa):
    evento_id = criar_evento_pequeno([(100, 10)])
    with SessaoEscrita() as db:
        db.get(Evento, evento_id).data_hora = agora() - timedelta(hours=1)
        db.commit()
    assert reservar(cliente, pessoa, evento_id, [1]).status_code == 409


def test_nova_reserva_no_mesmo_evento_troca_a_anterior(cliente, pessoa):
    a, b = livres(cliente, 3, 2, 3000)
    primeira = reservar(cliente, pessoa, 3, [a]).json()
    segunda = reservar(cliente, pessoa, 3, [b]).json()
    ocupados = set(cliente.get("/api/eventos/3/ocupacao").json()["ocupados"])
    assert a not in ocupados and b in ocupados
    antiga = cliente.get(f"/api/reservas/{primeira['codigo']}", headers=pessoa["cab"]).json()
    assert antiga["status"] == "CANCELADA" and antiga["ingressos"] == []
    ativa = cliente.get("/api/reservas/ativa?evento_id=3", headers=pessoa["cab"]).json()["reserva"]
    assert ativa["codigo"] == segunda["codigo"]


def test_pagar_cancelar_e_meus_ingressos(cliente, pessoa):
    a = livres(cliente, 3, 1, 5000)[0]
    codigo = reservar(cliente, pessoa, 3, [a]).json()["codigo"]
    pago = cliente.post(f"/api/reservas/{codigo}/pagar", headers=pessoa["cab"], json=dict(metodo="pix"))
    assert pago.status_code == 200 and pago.json()["status"] == "PAGA"
    # clicar duas vezes não cobra duas vezes
    again = cliente.post(f"/api/reservas/{codigo}/pagar", headers=pessoa["cab"])
    assert again.status_code == 200 and again.json()["paga_em"] == pago.json()["paga_em"]
    # compra paga não é cancelada por aqui
    assert cliente.delete(f"/api/reservas/{codigo}", headers=pessoa["cab"]).status_code == 409
    meus = cliente.get("/api/meus-ingressos", headers=pessoa["cab"]).json()
    assert len(meus) == 1 and meus[0]["evento"]["id"] == 3
    assert meus[0]["ingressos"][0]["assento_id"] == a
    assert meus[0]["ingressos"][0]["codigo"].startswith("ARN-")
    assert cliente.post(f"/api/reservas/{codigo}/pagar", headers=pessoa["cab"],
                        json=dict(metodo="boleto")).status_code == 422


def test_cancelar_libera_os_assentos(cliente, pessoa, outra_pessoa):
    a = livres(cliente, 3, 1, 6000)[0]
    codigo = reservar(cliente, pessoa, 3, [a]).json()["codigo"]
    assert cliente.delete(f"/api/reservas/{codigo}", headers=pessoa["cab"]).json()["status"] == "CANCELADA"
    assert a not in cliente.get("/api/eventos/3/ocupacao").json()["ocupados"]
    assert reservar(cliente, outra_pessoa, 3, [a]).status_code == 201


def test_reserva_de_outra_pessoa_parece_inexistente(cliente, pessoa, outra_pessoa):
    a = livres(cliente, 3, 1, 7000)[0]
    codigo = reservar(cliente, pessoa, 3, [a]).json()["codigo"]
    for metodo, caminho in (("get", f"/api/reservas/{codigo}"), ("delete", f"/api/reservas/{codigo}"),
                            ("post", f"/api/reservas/{codigo}/pagar")):
        r = getattr(cliente, metodo)(caminho, headers=outra_pessoa["cab"])
        assert r.status_code == 404, (metodo, r.text)
    # e a reserva continua intacta para a dona
    assert cliente.get(f"/api/reservas/{codigo}", headers=pessoa["cab"]).json()["status"] == "ATIVA"


def test_reserva_expirada_libera_assentos_e_nao_pode_ser_paga(cliente, pessoa, outra_pessoa):
    a = livres(cliente, 3, 1, 8000)[0]
    codigo = reservar(cliente, pessoa, 3, [a]).json()["codigo"]
    with SessaoEscrita() as db:  # "avança o relógio": vence a reserva
        db.scalar(select(Reserva).where(Reserva.codigo == codigo)).expira_em = agora() - timedelta(seconds=1)
        db.commit()
    assert a not in cliente.get("/api/eventos/3/ocupacao").json()["ocupados"]   # já aparece livre
    assert cliente.get("/api/reservas/ativa?evento_id=3", headers=pessoa["cab"]).json()["reserva"] is None
    r = cliente.post(f"/api/reservas/{codigo}/pagar", headers=pessoa["cab"])
    assert r.status_code == 410
    assert cliente.get(f"/api/reservas/{codigo}", headers=pessoa["cab"]).json()["status"] == "EXPIRADA"
    # e outra pessoa consegue o mesmo assento
    assert reservar(cliente, outra_pessoa, 3, [a]).status_code == 201


def test_banco_recusa_ingresso_duplicado_mesmo_sem_a_api():
    with SessaoEscrita() as db:
        existente = db.scalar(select(Ingresso).where(Ingresso.evento_id == 1).limit(1))
        db.add(Ingresso(codigo="ARN-DUPLICADO", reserva_id=existente.reserva_id, evento_id=1,
                        assento_id=existente.assento_id, lote_id=existente.lote_id, preco_centavos=1))
        with pytest.raises(IntegrityError):
            db.commit()


# ---------------------------------------------------------------- concorrência
def test_corrida_pelo_mesmo_assento_so_uma_pessoa_leva(cliente):
    pessoas = [cadastrar(cliente, nome=f"Corredor {i}") for i in range(10)]
    alvo = livres(cliente, 3, 1, 9000)[0]
    largada = threading.Barrier(len(pessoas))

    def tentar(p):
        with TestClient(app) as c:        # cada thread com o seu cliente
            largada.wait()
            return c.post("/api/reservas", headers=p["cab"], json=dict(evento_id=3, assentos=[alvo])).status_code

    with ThreadPoolExecutor(max_workers=len(pessoas)) as pool:
        codigos = list(pool.map(tentar, pessoas))
    assert sorted(codigos) == [201] + [409] * (len(pessoas) - 1), codigos
    with SessaoEscrita() as db:
        assert db.scalar(select(func.count(Ingresso.id)).where(Ingresso.evento_id == 3, Ingresso.assento_id == alvo)) == 1


def test_compras_simultaneas_em_assentos_diferentes_nao_perdem_nenhuma(cliente):
    pessoas = [cadastrar(cliente, nome=f"Paralelo {i}") for i in range(8)]
    alvos = livres(cliente, 2, 8, 12000)
    antes = cliente.get("/api/eventos/2").json()["vendidos"]
    largada = threading.Barrier(len(pessoas))

    def tentar(par):
        p, a = par
        with TestClient(app) as c:
            largada.wait()
            return c.post("/api/reservas", headers=p["cab"], json=dict(evento_id=2, assentos=[a])).status_code

    with ThreadPoolExecutor(max_workers=len(pessoas)) as pool:
        resultados = list(pool.map(tentar, zip(pessoas, alvos)))
    assert resultados == [201] * len(pessoas)
    assert cliente.get("/api/eventos/2").json()["vendidos"] == antes + len(pessoas)


# ---------------------------------------------------------------- site
def test_site_e_servido_com_tipos_corretos(cliente):
    pagina = cliente.get("/")
    assert pagina.status_code == 200 and "text/html" in pagina.headers["content-type"]
    js = cliente.get("/js/main.js")
    assert js.status_code == 200 and "javascript" in js.headers["content-type"]
    assert cliente.get("/api/auth/eu").headers["cache-control"] == "no-store"
    assert pagina.headers["x-content-type-options"] == "nosniff"
