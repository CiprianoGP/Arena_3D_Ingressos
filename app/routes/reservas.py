"""Reservar, pagar (simulado), cancelar e listar ingressos.

O PREÇO é sempre calculado aqui no servidor (categoria do setor x lote).
O navegador só diz QUAIS assentos quer: preço enviado pelo cliente não existe.
"""
import secrets
from datetime import timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from ..config import RESERVA_MINUTOS
from ..db import get_db, get_db_escrita
from ..errors import ErroNegocio
from ..models import Assento, Evento, Ingresso, Reserva, Setor, Usuario, agora
from ..schemas import PagamentoIn, ReservaIn
from ..security import usuario_atual
from ..servicos import (
    encerrar_reserva, iso, liberar_expiradas, lote_da_posicao, lotes_do_evento,
    contar_vendidos, preco_do_ingresso,
)

router = APIRouter()


def _ingresso_json(i: Ingresso) -> dict:
    a, s = i.assento, i.assento.setor
    return dict(
        codigo=i.codigo, assento_id=a.id, setor_id=s.id, setor=s.nome, setor_codigo=s.codigo,
        categoria=s.categoria.nome, fila=a.fila, numero=a.numero,
        lote=i.lote.nome, preco_centavos=i.preco_centavos,
    )


def _reserva_json(db: Session, r: Reserva) -> dict:
    ingressos = db.scalars(
        select(Ingresso).where(Ingresso.reserva_id == r.id)
        .options(joinedload(Ingresso.assento).joinedload(Assento.setor).joinedload(Setor.categoria), joinedload(Ingresso.lote))
        .order_by(Ingresso.id)
    ).unique().all()
    restante = max(0, int((r.expira_em - agora()).total_seconds())) if r.status == "ATIVA" else 0
    return dict(
        codigo=r.codigo, status=r.status, evento_id=r.evento_id, total_centavos=r.total_centavos,
        expira_em=iso(r.expira_em), segundos_restantes=restante, paga_em=iso(r.paga_em),
        ingressos=[_ingresso_json(i) for i in ingressos],
    )


def _minha_reserva(db: Session, codigo: str, usuario: Usuario) -> Reserva:
    r = db.scalar(select(Reserva).where(Reserva.codigo == codigo))
    # Reserva de outra pessoa responde igual a "não existe" (não revela que existe).
    if r is None or r.usuario_id != usuario.id:
        raise ErroNegocio(404, "Reserva não encontrada.")
    return r


@router.post("/reservas", status_code=201)
def reservar(dados: ReservaIn, usuario: Usuario = Depends(usuario_atual), db: Session = Depends(get_db_escrita)):
    if len(set(dados.assentos)) != len(dados.assentos):
        raise ErroNegocio(422, "Há assentos repetidos na escolha.")
    evento = db.get(Evento, dados.evento_id)
    if evento is None:
        raise ErroNegocio(404, "Evento não encontrado.")
    if evento.data_hora <= agora():
        raise ErroNegocio(409, "As vendas deste evento já foram encerradas.")

    liberar_expiradas(db, evento.id)

    # Quem escolhe de novo troca a reserva anterior daquele evento.
    anteriores = db.scalars(select(Reserva).where(
        Reserva.usuario_id == usuario.id, Reserva.evento_id == evento.id, Reserva.status == "ATIVA"))
    for anterior in anteriores:
        encerrar_reserva(db, anterior, "CANCELADA")
    db.flush()

    assentos = {a.id: a for a in db.scalars(
        select(Assento).where(Assento.id.in_(dados.assentos)).options(joinedload(Assento.setor).joinedload(Setor.categoria)))}
    if len(assentos) != len(dados.assentos):
        raise ErroNegocio(404, "Algum dos assentos escolhidos não existe.")

    ocupados = list(db.scalars(select(Ingresso.assento_id).where(
        Ingresso.evento_id == evento.id, Ingresso.assento_id.in_(dados.assentos))))
    if ocupados:
        db.rollback()
        raise ErroNegocio(409, "Alguém acabou de pegar um dos lugares. Escolha outros.", indisponiveis=sorted(ocupados))

    lotes = lotes_do_evento(db, evento.id)
    vendidos = contar_vendidos(db, evento.id)
    reserva = Reserva(
        codigo=secrets.token_hex(5).upper(), usuario_id=usuario.id, evento_id=evento.id, status="ATIVA",
        total_centavos=0, expira_em=agora() + timedelta(minutes=RESERVA_MINUTOS),
    )
    db.add(reserva)
    db.flush()

    total = 0
    for posicao, assento_id in enumerate(dados.assentos, start=vendidos + 1):
        assento = assentos[assento_id]
        lote = lote_da_posicao(lotes, posicao)
        preco = preco_do_ingresso(assento.setor.categoria.preco_base_centavos, lote)
        total += preco
        db.add(Ingresso(
            codigo="ARN-" + secrets.token_hex(4).upper(), reserva_id=reserva.id, evento_id=evento.id,
            assento_id=assento_id, lote_id=lote.id, preco_centavos=preco,
        ))
    reserva.total_centavos = total
    try:
        db.commit()
    except IntegrityError:
        # Rede de segurança: o UNIQUE do banco recusou um assento duplicado.
        db.rollback()
        raise ErroNegocio(409, "Alguém acabou de pegar um dos lugares. Escolha outros.", indisponiveis=[])
    return _reserva_json(db, reserva)


@router.get("/reservas/ativa")
def reserva_ativa(evento_id: int, usuario: Usuario = Depends(usuario_atual), db: Session = Depends(get_db)):
    """Reserva em andamento da pessoa neste evento (útil se ela recarregar a página)."""
    r = db.scalar(select(Reserva).where(
        Reserva.usuario_id == usuario.id, Reserva.evento_id == evento_id,
        Reserva.status == "ATIVA", Reserva.expira_em > agora()))
    return dict(reserva=_reserva_json(db, r) if r else None)


@router.get("/reservas/{codigo}")
def ver_reserva(codigo: str, usuario: Usuario = Depends(usuario_atual), db: Session = Depends(get_db)):
    return _reserva_json(db, _minha_reserva(db, codigo, usuario))


@router.post("/reservas/{codigo}/pagar")
def pagar(codigo: str, _dados: PagamentoIn | None = None, usuario: Usuario = Depends(usuario_atual),
          db: Session = Depends(get_db_escrita)):
    """Pagamento SIMULADO: marca a reserva como paga. Não existe cobrança real."""
    r = _minha_reserva(db, codigo, usuario)
    if r.status == "PAGA":
        return _reserva_json(db, r)  # repetir o clique não cobra duas vezes
    if r.status != "ATIVA":
        raise ErroNegocio(409, "Esta reserva não está mais ativa.")
    if r.expira_em <= agora():
        encerrar_reserva(db, r, "EXPIRADA")
        db.commit()
        raise ErroNegocio(410, "O tempo da reserva acabou e os lugares foram liberados.")
    r.status = "PAGA"
    r.paga_em = agora()
    db.commit()
    return _reserva_json(db, r)


@router.delete("/reservas/{codigo}")
def cancelar(codigo: str, usuario: Usuario = Depends(usuario_atual), db: Session = Depends(get_db_escrita)):
    r = _minha_reserva(db, codigo, usuario)
    if r.status == "PAGA":
        raise ErroNegocio(409, "Uma compra já paga não pode ser cancelada por aqui.")
    if r.status == "ATIVA":
        encerrar_reserva(db, r, "CANCELADA")
        db.commit()
    return _reserva_json(db, r)


@router.get("/meus-ingressos")
def meus_ingressos(usuario: Usuario = Depends(usuario_atual), db: Session = Depends(get_db)):
    reservas = db.scalars(
        select(Reserva).where(Reserva.usuario_id == usuario.id, Reserva.status == "PAGA")
        .order_by(Reserva.paga_em.desc())).all()
    eventos = {e.id: e for e in db.scalars(select(Evento).where(Evento.id.in_({r.evento_id for r in reservas})))} if reservas else {}
    saida = []
    for r in reservas:
        dados = _reserva_json(db, r)
        e = eventos[r.evento_id]
        dados["evento"] = dict(id=e.id, titulo=e.titulo, data_hora=iso(e.data_hora), local=e.local)
        saida.append(dados)
    return saida
