from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import get_db, get_db_escrita
from ..errors import ErroNegocio
from ..models import Usuario
from ..schemas import CadastroIn, EntrarIn, TokenOut, UsuarioOut
from ..security import HASH_FALSO, conferir_senha, criar_token, gerar_hash, usuario_atual

router = APIRouter()


def _resposta(usuario: Usuario) -> TokenOut:
    return TokenOut(
        access_token=criar_token(usuario.id),
        usuario=UsuarioOut(id=usuario.id, nome=usuario.nome, email=usuario.email),
    )


@router.post("/cadastro", response_model=TokenOut, status_code=201)
def cadastrar(dados: CadastroIn, db: Session = Depends(get_db_escrita)):
    if db.scalar(select(Usuario.id).where(Usuario.email == dados.email)):
        raise ErroNegocio(409, "Este e-mail já está cadastrado.")
    usuario = Usuario(nome=dados.nome, email=dados.email, senha_hash=gerar_hash(dados.senha))
    db.add(usuario)
    try:
        db.commit()
    except IntegrityError:  # duas pessoas cadastrando o mesmo e-mail ao mesmo tempo
        db.rollback()
        raise ErroNegocio(409, "Este e-mail já está cadastrado.")
    return _resposta(usuario)


@router.post("/entrar", response_model=TokenOut)
def entrar(dados: EntrarIn, db: Session = Depends(get_db)):
    usuario = db.scalar(select(Usuario).where(Usuario.email == dados.email))
    # Mesma mensagem e mesmo trabalho para "e-mail não existe" e "senha errada".
    senha_ok = conferir_senha(dados.senha, usuario.senha_hash if usuario else HASH_FALSO)
    if usuario is None or not senha_ok:
        raise ErroNegocio(401, "E-mail ou senha incorretos.")
    return _resposta(usuario)


@router.get("/eu", response_model=UsuarioOut)
def eu(usuario: Usuario = Depends(usuario_atual)):
    return UsuarioOut(id=usuario.id, nome=usuario.nome, email=usuario.email)
