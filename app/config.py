"""Configuração da aplicação.

Tudo que muda de um computador para outro vem de variáveis de ambiente.
Os valores padrão servem para rodar localmente sem configurar nada.
"""
import os
import secrets
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
PASTA_SITE = RAIZ / "frontend"

BANCO_URL = os.getenv("ARENA_BANCO_URL", f"sqlite:///{(RAIZ / 'arena.db').as_posix()}")

# Tempo que os lugares ficam segurados enquanto a pessoa paga.
RESERVA_MINUTOS = int(os.getenv("ARENA_RESERVA_MINUTOS", "5"))
MAX_ASSENTOS_POR_RESERVA = 6

TOKEN_HORAS = int(os.getenv("ARENA_TOKEN_HORAS", "4"))

# Custo do hash de senha (PBKDF2). 600 mil é a recomendação atual da OWASP
# para PBKDF2-HMAC-SHA256. Os testes usam um valor baixo só para ficarem rápidos.
PBKDF2_ITERACOES = int(os.getenv("ARENA_PBKDF2", "600000"))


def carregar_segredo() -> str:
    """Chave que assina os tokens de login.

    Ordem: variável de ambiente, depois o arquivo `.segredo` (criado na
    primeira execução e ignorado pelo Git). Nunca fica escrita no código.
    """
    valor = os.getenv("ARENA_SEGREDO")
    if valor:
        return valor
    arquivo = RAIZ / ".segredo"
    if arquivo.exists():
        return arquivo.read_text(encoding="utf-8").strip()
    valor = secrets.token_urlsafe(48)
    arquivo.write_text(valor, encoding="utf-8")
    try:
        arquivo.chmod(0o600)
    except OSError:
        pass  # no Windows o chmod não tem o mesmo efeito
    return valor


SEGREDO = carregar_segredo()
