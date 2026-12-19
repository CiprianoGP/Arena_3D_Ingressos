"""Conexão com o banco (SQLite) e sessões.

Usamos DOIS engines apontando para o mesmo arquivo:

* leitura  -> transações normais (BEGIN). Várias pessoas podem ler ao mesmo tempo.
* escrita  -> BEGIN IMMEDIATE. A transação já pega o "direito de escrever" no
  começo, então duas reservas simultâneas são executadas uma depois da outra.
  É isso que impede dois clientes de ficarem com o mesmo assento e de
  contarem o mesmo "ingresso nº 5000" para escolher o lote.

O modo WAL deixa as leituras continuarem enquanto uma escrita acontece.
"""
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

from .config import BANCO_URL


def _criar_engine(imediato: bool):
    engine = create_engine(
        BANCO_URL,
        connect_args={"check_same_thread": False, "timeout": 30},
    )

    @event.listens_for(engine, "connect")
    def _ao_conectar(conexao, _registro):
        # Desliga o BEGIN automático do módulo sqlite3: quem decide é o evento "begin".
        conexao.isolation_level = None
        cursor = conexao.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA synchronous=NORMAL")
        cursor.close()

    @event.listens_for(engine, "begin")
    def _ao_iniciar(conexao):
        conexao.exec_driver_sql("BEGIN IMMEDIATE" if imediato else "BEGIN")

    return engine


engine_leitura = _criar_engine(imediato=False)
engine_escrita = _criar_engine(imediato=True)

SessaoLeitura = sessionmaker(bind=engine_leitura, expire_on_commit=False)
SessaoEscrita = sessionmaker(bind=engine_escrita, expire_on_commit=False)


def get_db():
    db = SessaoLeitura()
    try:
        yield db
    finally:
        db.close()


def get_db_escrita():
    db = SessaoEscrita()
    try:
        yield db
    finally:
        db.close()
