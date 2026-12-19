"""Senhas e tokens de login."""
import base64
import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, Header
from sqlalchemy.orm import Session

from .config import PBKDF2_ITERACOES, SEGREDO, TOKEN_HORAS
from .db import get_db
from .errors import ErroNegocio
from .models import Usuario

ALGORITMO = "HS256"


def _b64(dados: bytes) -> str:
    return base64.b64encode(dados).decode("ascii")


def gerar_hash(senha: str) -> str:
    """PBKDF2-HMAC-SHA256 com sal aleatório. Formato: pbkdf2_sha256$iter$sal$hash."""
    sal = secrets.token_bytes(16)
    h = hashlib.pbkdf2_hmac("sha256", senha.encode("utf-8"), sal, PBKDF2_ITERACOES)
    return f"pbkdf2_sha256${PBKDF2_ITERACOES}${_b64(sal)}${_b64(h)}"


def conferir_senha(senha: str, guardado: str) -> bool:
    try:
        formato, iteracoes, sal_b64, hash_b64 = guardado.split("$")
        if formato != "pbkdf2_sha256":
            return False
        sal = base64.b64decode(sal_b64)
        esperado = base64.b64decode(hash_b64)
        h = hashlib.pbkdf2_hmac("sha256", senha.encode("utf-8"), sal, int(iteracoes))
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(h, esperado)


# Usado quando o e-mail não existe, para o tempo de resposta não revelar isso.
HASH_FALSO = gerar_hash("senha-que-ninguem-usa")


def criar_token(usuario_id: int) -> str:
    agora = datetime.now(timezone.utc)
    carga = {"sub": str(usuario_id), "iat": agora, "exp": agora + timedelta(hours=TOKEN_HORAS)}
    return jwt.encode(carga, SEGREDO, algorithm=ALGORITMO)


def usuario_atual(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> Usuario:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise ErroNegocio(401, "Entre na sua conta para continuar.")
    token = authorization[7:].strip()
    try:
        carga = jwt.decode(token, SEGREDO, algorithms=[ALGORITMO])  # só HS256 é aceito
        usuario_id = int(carga["sub"])
    except (jwt.PyJWTError, KeyError, ValueError):
        raise ErroNegocio(401, "Sua sessão expirou. Entre novamente.")
    usuario = db.get(Usuario, usuario_id)
    if usuario is None:
        raise ErroNegocio(401, "Sua sessão expirou. Entre novamente.")
    return usuario
