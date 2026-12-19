"""Geometria do estádio: a fonte única da verdade.

O servidor usa este arquivo para criar os assentos no banco e o navegador
recebe o mesmo desenho em JSON (`GET /api/estadio/layout`) para montar o 3D.
Assim o número de cada cadeira no banco é sempre o da cadeira que você clica.

Como o estádio é descrito
-------------------------
O campo fica no centro (x = comprimento, z = largura, y = altura). Em volta
dele corre um "anel" em forma de retângulo de cantos arredondados, feito de
8 trechos: 4 retas (Leste, Sul, Oeste, Norte) e 4 curvas (os cantos).

Cada fileira de cadeiras é uma cópia desse anel afastada `d` metros do campo.
Ponto do anel = ponto base + normal * d. Isso vale para retas e curvas, e por
isso a mesma fórmula serve para o desenho 3D e para contar as cadeiras.

Dois níveis (inferior e superior) com um corredor entre eles. Cada nível é
cortado em setores. Cada setor sabe quantas cadeiras tem em cada fileira.
"""
from math import radians, hypot, floor

COMPRIMENTO_CAMPO = 105.0
LARGURA_CAMPO = 68.0

# Borda interna do primeiro degrau (campo + faixa de escape ao redor).
A0 = 61.5       # meia distância no eixo x (atrás dos gols)
B0 = 41.0       # meia distância no eixo z (lateral)
RAIO0 = 14.0    # raio dos cantos arredondados
LX = A0 - RAIO0
LZ = B0 - RAIO0

ESPACO_CADEIRA = 0.62  # metros entre o centro de duas cadeiras

NIVEIS = {
    "inferior": dict(fileiras=14, d0=0.0, profundidade=0.85, altura0=1.3, degrau=0.42),
    "superior": dict(fileiras=16, d0=16.9, profundidade=0.85, altura0=11.0, degrau=0.60),
}

# Preços base por categoria, em centavos (dinheiro nunca é guardado em float).
CATEGORIAS = [
    dict(id="premium", nome="Premium", preco_base_centavos=38000, cor="#F25C54"),
    dict(id="inferior", nome="Inferior", preco_base_centavos=22000, cor="#3DA5D9"),
    dict(id="superior", nome="Superior", preco_base_centavos=14000, cor="#7768AE"),
    dict(id="popular", nome="Popular", preco_base_centavos=9000, cor="#2FB59B"),
]

SEGMENTOS = [
    dict(nome="Leste", tipo="reta", p0=[A0, -LZ], p1=[A0, LZ], normal=[1, 0]),
    dict(nome="Sudeste", tipo="curva", centro=[LX, LZ], raio=RAIO0, ang0=0, ang1=90),
    dict(nome="Sul", tipo="reta", p0=[LX, B0], p1=[-LX, B0], normal=[0, 1]),
    dict(nome="Sudoeste", tipo="curva", centro=[-LX, LZ], raio=RAIO0, ang0=90, ang1=180),
    dict(nome="Oeste", tipo="reta", p0=[-A0, LZ], p1=[-A0, -LZ], normal=[-1, 0]),
    dict(nome="Noroeste", tipo="curva", centro=[-LX, -LZ], raio=RAIO0, ang0=180, ang1=270),
    dict(nome="Norte", tipo="reta", p0=[-LX, -B0], p1=[LX, -B0], normal=[0, -1]),
    dict(nome="Nordeste", tipo="curva", centro=[LX, -LZ], raio=RAIO0, ang0=270, ang1=360),
]

# (índice do segmento, sigla, em quantos setores é dividido)
_DIVISOES = [
    (0, "L", 1), (1, "SE", 1), (2, "S", 3), (3, "SO", 1),
    (4, "O", 1), (5, "NO", 1), (6, "N", 3), (7, "NE", 1),
]


def _categoria(nivel: str, segmento: str, parte: int) -> str:
    if nivel == "inferior":
        if segmento in ("Norte", "Sul"):
            return "premium" if parte == 2 else "inferior"   # o meio da lateral é o melhor lugar
        if segmento in ("Leste", "Oeste"):
            return "popular"
        return "inferior"                                      # cantos
    return "superior" if segmento in ("Norte", "Sul") else "popular"


def comprimento_fileira(seg: dict, d: float, t0: float, t1: float) -> float:
    """Comprimento (m) do trecho [t0, t1] do segmento, a `d` metros do campo."""
    if seg["tipo"] == "reta":
        x0, z0 = seg["p0"]
        x1, z1 = seg["p1"]
        return hypot(x1 - x0, z1 - z0) * (t1 - t0)
    arco = radians(seg["ang1"] - seg["ang0"]) * (t1 - t0)
    return (seg["raio"] + d) * arco


def _cadeiras_por_fileira(seg: dict, nivel: str, t0: float, t1: float) -> list[int]:
    n = NIVEIS[nivel]
    resultado = []
    for r in range(n["fileiras"]):
        d_centro = n["d0"] + r * n["profundidade"] + n["profundidade"] / 2
        resultado.append(floor(comprimento_fileira(seg, d_centro, t0, t1) / ESPACO_CADEIRA + 1e-9))
    return resultado


def _montar_setores() -> list[dict]:
    setores = []
    proximo_assento = 1
    for nivel in ("inferior", "superior"):
        for indice, sigla, partes in _DIVISOES:
            seg = SEGMENTOS[indice]
            for p in range(partes):
                t0, t1 = p / partes, (p + 1) / partes
                numero = f" {p + 1}" if partes > 1 else ""
                fileiras = _cadeiras_por_fileira(seg, nivel, t0, t1)
                total = sum(fileiras)
                setores.append(dict(
                    id=len(setores) + 1,
                    codigo=f"{'INF' if nivel == 'inferior' else 'SUP'}-{sigla}{p + 1 if partes > 1 else ''}",
                    nome=f"{nivel.capitalize()} {seg['nome']}{numero}",
                    nivel=nivel,
                    segmento=indice,
                    t0=round(t0, 6),
                    t1=round(t1, 6),
                    categoria=_categoria(nivel, seg["nome"], p + 1),
                    fileiras=fileiras,
                    primeiro_assento=proximo_assento,
                    total=total,
                ))
                proximo_assento += total
    return setores


SETORES = _montar_setores()
TOTAL_ASSENTOS = sum(s["total"] for s in SETORES)


def layout_publico() -> dict:
    """O que o navegador recebe para desenhar o estádio."""
    return dict(
        campo=dict(comprimento=COMPRIMENTO_CAMPO, largura=LARGURA_CAMPO),
        anel=dict(a=A0, b=B0, raio=RAIO0),
        niveis=NIVEIS,
        segmentos=SEGMENTOS,
        categorias=CATEGORIAS,
        setores=SETORES,
        total_assentos=TOTAL_ASSENTOS,
    )


def iterar_assentos():
    """Gera (id, setor_id, fila, numero) na MESMA ordem usada no navegador."""
    for s in SETORES:
        id_atual = s["primeiro_assento"]
        for fila, quantidade in enumerate(s["fileiras"], start=1):
            for numero in range(1, quantidade + 1):
                yield id_atual, s["id"], fila, numero
                id_atual += 1


if __name__ == "__main__":
    print(f"{len(SETORES)} setores, {TOTAL_ASSENTOS} assentos")
    for s in SETORES:
        print(f"{s['codigo']:8} {s['nome']:24} {s['categoria']:9} {s['total']:5}  (ids {s['primeiro_assento']}..{s['primeiro_assento'] + s['total'] - 1})")
