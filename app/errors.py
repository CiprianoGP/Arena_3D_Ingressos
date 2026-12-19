"""Erro de regra de negócio com mensagem em português.

Vira uma resposta JSON `{"detail": "mensagem", ...extras}`. Os extras servem,
por exemplo, para dizer ao navegador QUAIS assentos deixaram de estar livres.
"""


class ErroNegocio(Exception):
    def __init__(self, status: int, mensagem: str, **extras):
        self.status = status
        self.mensagem = mensagem
        self.extras = extras
        super().__init__(mensagem)
