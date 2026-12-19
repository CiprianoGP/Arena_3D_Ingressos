"""Configuração dos testes: banco temporário e senhas com hash rápido."""
import os
import tempfile
import uuid
from pathlib import Path

# Tem de vir ANTES de importar o app (a configuração é lida na importação).
_pasta = tempfile.mkdtemp(prefix="arena-testes-")
os.environ["ARENA_BANCO_URL"] = f"sqlite:///{Path(_pasta, 'teste.db').as_posix()}"
os.environ["ARENA_PBKDF2"] = "1000"
os.environ["ARENA_SEGREDO"] = "segredo-so-dos-testes-com-mais-de-32-bytes-ok"

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture(scope="session")
def cliente():
    with TestClient(app) as c:  # entrar no "with" roda o seed
        yield c


def cadastrar(cliente, nome="Pessoa Teste", senha="senha-forte-123"):
    email = f"{uuid.uuid4().hex[:10]}@teste.dev"
    r = cliente.post("/api/auth/cadastro", json=dict(nome=nome, email=email, senha=senha))
    assert r.status_code == 201, r.text
    dados = r.json()
    return dict(email=email, senha=senha, id=dados["usuario"]["id"],
                cab={"Authorization": f"Bearer {dados['access_token']}"})


@pytest.fixture()
def pessoa(cliente):
    return cadastrar(cliente)


@pytest.fixture()
def outra_pessoa(cliente):
    return cadastrar(cliente, nome="Outra Pessoa")
