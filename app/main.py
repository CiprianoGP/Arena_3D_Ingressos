"""Ponto de entrada: `python -m uvicorn app.main:app --reload`.

Um único servidor entrega a API (/api/...) e o site (pasta `frontend/`).
Como o navegador acessa tudo pelo mesmo endereço, não existe CORS para configurar.
"""
import mimetypes
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from .config import PASTA_SITE
from .db import SessaoEscrita, engine_escrita
from .errors import ErroNegocio
from .models import Base
from .routes import auth, eventos, reservas
from .seed import semear

# No Windows o registro do sistema às vezes diz que .js é "text/plain", e o navegador
# recusa módulos ES com esse tipo. Declaramos o tipo certo explicitamente.
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("font/woff2", ".woff2")


@asynccontextmanager
async def ciclo_de_vida(_app: FastAPI):
    Base.metadata.create_all(engine_escrita)
    with SessaoEscrita() as db:
        semear(db)
    yield


app = FastAPI(
    title="Arena 3D: API de ingressos",
    description="Estádio 3D com venda de ingressos por evento e lote. Projeto de portfólio com dados fictícios.",
    version="1.0.0",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    redoc_url=None,
    lifespan=ciclo_de_vida,
)


@app.exception_handler(ErroNegocio)
async def tratar_erro_negocio(_req: Request, erro: ErroNegocio):
    return JSONResponse(status_code=erro.status, content={"detail": erro.mensagem, **erro.extras})


@app.exception_handler(RequestValidationError)
async def tratar_validacao(_req: Request, erro: RequestValidationError):
    # Mensagem curta e legível em vez da lista técnica do Pydantic.
    primeiro = erro.errors()[0] if erro.errors() else {}
    campo = ".".join(str(p) for p in primeiro.get("loc", [])[1:]) or "dados"
    texto = primeiro.get("msg", "Dados inválidos.").replace("Value error, ", "")
    return JSONResponse(status_code=422, content={"detail": f"Dados inválidos ({campo}): {texto}"})


@app.middleware("http")
async def cabecalhos(request: Request, call_next):
    resposta = await call_next(request)
    resposta.headers["X-Content-Type-Options"] = "nosniff"
    resposta.headers["X-Frame-Options"] = "DENY"
    resposta.headers["Referrer-Policy"] = "same-origin"
    if request.url.path.startswith("/api/"):
        resposta.headers["Cache-Control"] = "no-store"
    return resposta


app.include_router(auth.router, prefix="/api/auth", tags=["Conta"])
app.include_router(eventos.router, prefix="/api", tags=["Estádio e eventos"])
app.include_router(reservas.router, prefix="/api", tags=["Reservas e ingressos"])

# O site fica por último: qualquer caminho que não seja /api cai aqui.
app.mount("/", StaticFiles(directory=PASTA_SITE, html=True), name="site")
