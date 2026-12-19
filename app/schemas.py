"""Formato dos dados que entram e saem da API (Pydantic)."""
import re

from pydantic import BaseModel, Field, field_validator

EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class CadastroIn(BaseModel):
    nome: str = Field(min_length=2, max_length=80)
    email: str = Field(max_length=120)
    senha: str = Field(min_length=8, max_length=72)

    @field_validator("nome")
    @classmethod
    def _nome(cls, v: str) -> str:
        v = " ".join(v.split())
        if len(v) < 2:
            raise ValueError("Informe seu nome.")
        return v

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        v = v.strip().lower()
        if not EMAIL.match(v):
            raise ValueError("E-mail inválido.")
        return v


class EntrarIn(BaseModel):
    email: str = Field(max_length=120)
    senha: str = Field(max_length=72)

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        return v.strip().lower()


class UsuarioOut(BaseModel):
    id: int
    nome: str
    email: str


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    usuario: UsuarioOut


class ReservaIn(BaseModel):
    evento_id: int
    assentos: list[int] = Field(min_length=1, max_length=6)


class PagamentoIn(BaseModel):
    """Pagamento SIMULADO: nenhum dado de cartão é recebido ou guardado."""
    metodo: str = Field(default="pix", pattern="^(pix|cartao)$")
