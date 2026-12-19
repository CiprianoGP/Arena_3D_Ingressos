"""Dados de demonstração: categorias, setores, assentos, eventos e vendas.

Roda sozinho na primeira vez que o servidor sobe com o banco vazio.
Tudo é fictício (times, datas e vendas). As vendas "pré-existentes" ficam
em nome de um usuário da bilheteria que não consegue fazer login.
"""
import random
from datetime import datetime, timedelta

from sqlalchemy import insert, select
from sqlalchemy.orm import Session

from . import layout
from .models import (
    Assento, Categoria, Evento, Ingresso, Lote, Reserva, Setor, Usuario, agora,
)
from .servicos import lote_da_posicao, preco_do_ingresso

BILHETERIA_EMAIL = "bilheteria@arena.invalid"

# (título, casa, visitante, dias a partir de hoje, fração de ocupação, lotes)
EVENTOS = [
    ("Final do Estadual: Planalto FC x Candango EC", "Planalto FC", "Candango EC", 52, 1.00,
     [("1º lote", 100, 5000), ("2º lote", 120, 5000), ("3º lote", 145, None)]),
    ("Planalto FC x Vale do Sol", "Planalto FC", "Vale do Sol", 66, 0.40,
     [("1º lote", 100, 4000), ("2º lote", 115, 6000), ("3º lote", 135, None)]),
    ("Candango EC x Cerrado Atlético", "Candango EC", "Cerrado Atlético", 80, 0.08,
     [("1º lote", 100, 3000), ("2º lote", 115, 6000), ("3º lote", 135, None)]),
]

# Chance de um assento já estar vendido, por categoria, no jogo mais disputado.
OCUPACAO = {"premium": 0.85, "inferior": 0.68, "popular": 0.60, "superior": 0.45}


def _marcar_ocupados(rnd: random.Random, quantidade: int, p: float) -> list[bool]:
    """Sorteia ocupação com 'grupos': quem compra costuma sentar junto.

    Cadeia de Markov com a mesma taxa média `p`, mas com ocupados vizinhos.
    """
    if p <= 0:
        return [False] * quantidade
    p = min(p, 0.97)
    a = 0.5 + 0.5 * p                  # chance de continuar ocupado
    b = p * (1 - a) / (1 - p)          # chance de começar um grupo
    estados, atual = [], rnd.random() < p
    for _ in range(quantidade):
        estados.append(atual)
        atual = rnd.random() < (a if atual else b)
    return estados


def semear(db: Session) -> None:
    if db.scalar(select(Evento.id).limit(1)) is not None:
        return

    # --- estrutura fixa do estádio -----------------------------------------
    db.add_all(Categoria(**c) for c in layout.CATEGORIAS)
    db.flush()
    for s in layout.SETORES:
        db.add(Setor(
            id=s["id"], codigo=s["codigo"], nome=s["nome"], nivel=s["nivel"],
            categoria_id=s["categoria"], segmento=s["segmento"], t0=s["t0"], t1=s["t1"],
            total=s["total"], primeiro_assento=s["primeiro_assento"],
        ))
    db.flush()
    db.execute(insert(Assento), [
        dict(id=i, setor_id=setor_id, fila=fila, numero=numero)
        for i, setor_id, fila, numero in layout.iterar_assentos()
    ])

    # --- usuário que "vendeu" os ingressos de demonstração ------------------
    bilheteria = Usuario(nome="Bilheteria (demonstração)", email=BILHETERIA_EMAIL, senha_hash="!")
    db.add(bilheteria)
    db.flush()

    base_por_setor = {s["id"]: next(c for c in layout.CATEGORIAS if c["id"] == s["categoria"]) for s in layout.SETORES}
    hoje = agora().replace(hour=22, minute=0, second=0, microsecond=0)  # 19h em Brasília

    for numero, (titulo, casa, visitante, dias, fracao, lotes_def) in enumerate(EVENTOS, start=1):
        evento = Evento(
            titulo=titulo, casa=casa, visitante=visitante,
            data_hora=hoje + timedelta(days=dias), local="Arena Planalto (fictício)",
        )
        db.add(evento)
        db.flush()

        restante = layout.TOTAL_ASSENTOS - sum(q for _, _, q in lotes_def if q)
        lotes = []
        for ordem, (nome, pct, qtd) in enumerate(lotes_def, start=1):
            lote = Lote(evento_id=evento.id, ordem=ordem, nome=nome, multiplicador_pct=pct, quantidade=qtd or restante)
            db.add(lote)
            lotes.append(lote)
        db.flush()

        # Vendas anteriores, em ordem de assento, todas numa reserva já paga.
        rnd = random.Random(1000 + numero)
        reserva = Reserva(
            codigo=f"BILH{numero:04d}", usuario_id=bilheteria.id, evento_id=evento.id,
            status="PAGA", total_centavos=0, criada_em=agora(), expira_em=agora(), paga_em=agora(),
        )
        db.add(reserva)
        db.flush()

        linhas, total, posicao = [], 0, 0
        for s in layout.SETORES:
            p = OCUPACAO[s["categoria"]] * fracao
            ocupados = _marcar_ocupados(rnd, s["total"], p)
            for deslocamento, ocupado in enumerate(ocupados):
                if not ocupado:
                    continue
                posicao += 1
                lote = lote_da_posicao(lotes, posicao)
                preco = preco_do_ingresso(base_por_setor[s["id"]]["preco_base_centavos"], lote)
                total += preco
                assento_id = s["primeiro_assento"] + deslocamento
                linhas.append(dict(
                    codigo=f"ARN-S{numero}-{assento_id:05d}", reserva_id=reserva.id, evento_id=evento.id,
                    assento_id=assento_id, lote_id=lote.id, preco_centavos=preco,
                ))
        db.execute(insert(Ingresso), linhas)
        reserva.total_centavos = total

    db.commit()
