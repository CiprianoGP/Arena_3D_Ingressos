"""Regras de negócio: vendas, lotes, preços e expiração das reservas."""
from datetime import datetime

from sqlalchemy import and_, delete, func, or_, select, update
from sqlalchemy.orm import Session

from .models import Evento, Ingresso, Lote, Reserva, agora


def iso(dt: datetime | None) -> str | None:
    """Datas saem sempre em UTC com 'Z' no fim (o navegador converte para o fuso local)."""
    return None if dt is None else dt.replace(microsecond=0).isoformat() + "Z"


def _conta_como_ocupado(momento: datetime):
    """Ingresso vale se a reserva foi paga OU ainda está dentro do prazo."""
    return or_(
        Reserva.status == "PAGA",
        and_(Reserva.status == "ATIVA", Reserva.expira_em > momento),
    )


def ids_ocupados(db: Session, evento_id: int) -> list[int]:
    consulta = (
        select(Ingresso.assento_id)
        .join(Reserva, Ingresso.reserva_id == Reserva.id)
        .where(Ingresso.evento_id == evento_id, _conta_como_ocupado(agora()))
        .order_by(Ingresso.assento_id)
    )
    return list(db.scalars(consulta))


def contar_vendidos(db: Session, evento_id: int) -> int:
    consulta = (
        select(func.count(Ingresso.id))
        .join(Reserva, Ingresso.reserva_id == Reserva.id)
        .where(Ingresso.evento_id == evento_id, _conta_como_ocupado(agora()))
    )
    return db.scalar(consulta) or 0


def lotes_do_evento(db: Session, evento_id: int) -> list[Lote]:
    return list(db.scalars(select(Lote).where(Lote.evento_id == evento_id).order_by(Lote.ordem)))


def lote_da_posicao(lotes: list[Lote], posicao: int) -> Lote:
    """Em qual lote cai o ingresso de número `posicao` (1 = primeiro vendido)?"""
    acumulado = 0
    for lote in lotes:
        acumulado += lote.quantidade
        if posicao <= acumulado:
            return lote
    return lotes[-1]


def preco_do_ingresso(preco_base_centavos: int, lote: Lote) -> int:
    return preco_base_centavos * lote.multiplicador_pct // 100


def lote_atual(lotes: list[Lote], vendidos: int) -> dict:
    """Lote em que será vendido o PRÓXIMO ingresso e quantos faltam nele."""
    acumulado = 0
    for lote in lotes:
        acumulado += lote.quantidade
        if vendidos < acumulado:
            return dict(
                ordem=lote.ordem, nome=lote.nome, multiplicador_pct=lote.multiplicador_pct,
                quantidade=lote.quantidade, restantes=acumulado - vendidos,
            )
    ultimo = lotes[-1]
    return dict(
        ordem=ultimo.ordem, nome=ultimo.nome, multiplicador_pct=ultimo.multiplicador_pct,
        quantidade=ultimo.quantidade, restantes=0,
    )


def resumo_evento(db: Session, evento: Evento, total_assentos: int, preco_minimo_base: int) -> dict:
    lotes = lotes_do_evento(db, evento.id)
    vendidos = contar_vendidos(db, evento.id)
    atual = lote_atual(lotes, vendidos)
    return dict(
        id=evento.id,
        titulo=evento.titulo,
        casa=evento.casa,
        visitante=evento.visitante,
        data_hora=iso(evento.data_hora),
        local=evento.local,
        total_assentos=total_assentos,
        vendidos=vendidos,
        esgotado=vendidos >= total_assentos,
        lote_atual=atual,
        lotes=[dict(ordem=l.ordem, nome=l.nome, multiplicador_pct=l.multiplicador_pct, quantidade=l.quantidade) for l in lotes],
        preco_a_partir_centavos=preco_minimo_base * atual["multiplicador_pct"] // 100,
    )


def liberar_expiradas(db: Session, evento_id: int) -> None:
    """Marca como EXPIRADA toda reserva vencida e devolve os assentos ao mapa.

    Só roda dentro de transações de escrita (BEGIN IMMEDIATE).
    """
    ids = list(db.scalars(
        select(Reserva.id).where(
            Reserva.evento_id == evento_id, Reserva.status == "ATIVA", Reserva.expira_em <= agora()
        )
    ))
    if ids:
        db.execute(delete(Ingresso).where(Ingresso.reserva_id.in_(ids)))
        db.execute(update(Reserva).where(Reserva.id.in_(ids)).values(status="EXPIRADA"))


def encerrar_reserva(db: Session, reserva: Reserva, novo_status: str) -> None:
    """Cancela ou expira uma reserva e solta os assentos dela."""
    db.execute(delete(Ingresso).where(Ingresso.reserva_id == reserva.id))
    reserva.status = novo_status
