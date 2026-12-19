from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import layout
from ..db import get_db
from ..errors import ErroNegocio
from ..models import Evento
from ..servicos import contar_vendidos, ids_ocupados, lote_atual, lotes_do_evento, resumo_evento

router = APIRouter()

PRECO_MINIMO_BASE = min(c["preco_base_centavos"] for c in layout.CATEGORIAS)


@router.get("/estadio/layout")
def estadio_layout():
    """Desenho do estádio (setores, filas e cadeiras) para o navegador montar o 3D."""
    return layout.layout_publico()


@router.get("/eventos")
def listar_eventos(db: Session = Depends(get_db)):
    eventos = db.scalars(select(Evento).order_by(Evento.data_hora))
    return [resumo_evento(db, e, layout.TOTAL_ASSENTOS, PRECO_MINIMO_BASE) for e in eventos]


def _evento_ou_404(db: Session, evento_id: int) -> Evento:
    evento = db.get(Evento, evento_id)
    if evento is None:
        raise ErroNegocio(404, "Evento não encontrado.")
    return evento


@router.get("/eventos/{evento_id}")
def detalhar_evento(evento_id: int, db: Session = Depends(get_db)):
    evento = _evento_ou_404(db, evento_id)
    return resumo_evento(db, evento, layout.TOTAL_ASSENTOS, PRECO_MINIMO_BASE)


@router.get("/eventos/{evento_id}/ocupacao")
def ocupacao(evento_id: int, db: Session = Depends(get_db)):
    """Ids dos assentos que não estão mais livres (vendidos ou segurados) e o lote atual."""
    _evento_ou_404(db, evento_id)
    ocupados = ids_ocupados(db, evento_id)
    vendidos = len(ocupados)
    return dict(
        ocupados=ocupados,
        vendidos=vendidos,
        esgotado=vendidos >= layout.TOTAL_ASSENTOS,
        lote_atual=lote_atual(lotes_do_evento(db, evento_id), vendidos),
    )
