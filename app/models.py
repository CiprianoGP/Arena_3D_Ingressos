"""Tabelas do banco (SQLAlchemy 2.0).

Regras que o próprio banco garante, sem depender do código:
* e-mail único por usuário;
* um assento só pode ter UM ingresso por evento (UNIQUE evento_id + assento_id);
* chaves estrangeiras ativas (não existe ingresso de assento que não existe).
"""
from datetime import datetime, timezone

from sqlalchemy import (
    DateTime, Float, ForeignKey, Index, Integer, String, UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def agora() -> datetime:
    """Data e hora atuais em UTC, sem fuso (é assim que o SQLite guarda)."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Base(DeclarativeBase):
    pass


class Usuario(Base):
    __tablename__ = "usuarios"

    id: Mapped[int] = mapped_column(primary_key=True)
    nome: Mapped[str] = mapped_column(String(80))
    email: Mapped[str] = mapped_column(String(120), unique=True, index=True)
    senha_hash: Mapped[str] = mapped_column(String(200))
    criado_em: Mapped[datetime] = mapped_column(DateTime, default=agora)


class Categoria(Base):
    """Faixa de preço dos setores (Premium, Inferior, Superior, Popular)."""
    __tablename__ = "categorias"

    id: Mapped[str] = mapped_column(String(20), primary_key=True)
    nome: Mapped[str] = mapped_column(String(40))
    preco_base_centavos: Mapped[int] = mapped_column(Integer)
    cor: Mapped[str] = mapped_column(String(9))


class Setor(Base):
    __tablename__ = "setores"

    id: Mapped[int] = mapped_column(primary_key=True)
    codigo: Mapped[str] = mapped_column(String(12), unique=True)
    nome: Mapped[str] = mapped_column(String(60))
    nivel: Mapped[str] = mapped_column(String(10))
    categoria_id: Mapped[str] = mapped_column(ForeignKey("categorias.id"))
    segmento: Mapped[int] = mapped_column(Integer)
    t0: Mapped[float] = mapped_column(Float)
    t1: Mapped[float] = mapped_column(Float)
    total: Mapped[int] = mapped_column(Integer)
    primeiro_assento: Mapped[int] = mapped_column(Integer)

    categoria: Mapped[Categoria] = relationship()


class Assento(Base):
    __tablename__ = "assentos"
    __table_args__ = (UniqueConstraint("setor_id", "fila", "numero"),)

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    setor_id: Mapped[int] = mapped_column(ForeignKey("setores.id"), index=True)
    fila: Mapped[int] = mapped_column(Integer)
    numero: Mapped[int] = mapped_column(Integer)

    setor: Mapped[Setor] = relationship()


class Evento(Base):
    __tablename__ = "eventos"

    id: Mapped[int] = mapped_column(primary_key=True)
    titulo: Mapped[str] = mapped_column(String(120))
    casa: Mapped[str] = mapped_column(String(60))
    visitante: Mapped[str] = mapped_column(String(60))
    data_hora: Mapped[datetime] = mapped_column(DateTime)
    local: Mapped[str] = mapped_column(String(80))


class Lote(Base):
    """Lote de ingressos de um evento.

    Os ingressos são vendidos em ordem: os primeiros `quantidade` do 1º lote,
    os seguintes do 2º, e assim por diante. Cada lote multiplica o preço base
    (multiplicador_pct = 100 é o preço cheio, 120 é +20%).
    """
    __tablename__ = "lotes"
    __table_args__ = (UniqueConstraint("evento_id", "ordem"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    evento_id: Mapped[int] = mapped_column(ForeignKey("eventos.id"), index=True)
    ordem: Mapped[int] = mapped_column(Integer)
    nome: Mapped[str] = mapped_column(String(20))
    multiplicador_pct: Mapped[int] = mapped_column(Integer)
    quantidade: Mapped[int] = mapped_column(Integer)


class Reserva(Base):
    """Um carrinho em andamento (ATIVA) ou encerrado (PAGA, CANCELADA, EXPIRADA)."""
    __tablename__ = "reservas"

    id: Mapped[int] = mapped_column(primary_key=True)
    codigo: Mapped[str] = mapped_column(String(12), unique=True)
    usuario_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id"), index=True)
    evento_id: Mapped[int] = mapped_column(ForeignKey("eventos.id"))
    status: Mapped[str] = mapped_column(String(10), default="ATIVA")
    total_centavos: Mapped[int] = mapped_column(Integer)
    criada_em: Mapped[datetime] = mapped_column(DateTime, default=agora)
    expira_em: Mapped[datetime] = mapped_column(DateTime)
    paga_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    ingressos: Mapped[list["Ingresso"]] = relationship(back_populates="reserva")


class Ingresso(Base):
    """Um assento em um evento. Só existe enquanto a reserva está ATIVA ou PAGA."""
    __tablename__ = "ingressos"
    __table_args__ = (
        UniqueConstraint("evento_id", "assento_id", name="uq_ingresso_evento_assento"),
        Index("ix_ingresso_reserva", "reserva_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    codigo: Mapped[str] = mapped_column(String(16), unique=True)
    reserva_id: Mapped[int] = mapped_column(ForeignKey("reservas.id"))
    evento_id: Mapped[int] = mapped_column(ForeignKey("eventos.id"))
    assento_id: Mapped[int] = mapped_column(ForeignKey("assentos.id"))
    lote_id: Mapped[int] = mapped_column(ForeignKey("lotes.id"))
    preco_centavos: Mapped[int] = mapped_column(Integer)

    reserva: Mapped[Reserva] = relationship(back_populates="ingressos")
    assento: Mapped[Assento] = relationship()
    lote: Mapped[Lote] = relationship()
