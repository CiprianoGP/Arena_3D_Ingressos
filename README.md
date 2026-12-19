# Arena Planalto — ingressos em um estádio 3D

Site de venda de ingressos em que você **gira o estádio em 3D**, clica numa cadeira e **vê o campo do lugar escolhido**, como se já estivesse sentado lá. A compra funciona de verdade por trás: cadastro, reserva com tempo limite, pagamento simulado e preço que sobe a cada **lote** do evento.

> **Projeto de estudo / portfólio.** O estádio, os clubes (Planalto FC, Candango EC, Vale do Sol…), os eventos, os preços e as vendas são **fictícios**. O pagamento é **simulado**: nenhum dado de cartão é pedido ou guardado. Não usa nome, escudo ou design de nenhum estádio ou clube real.

![Órbita 3D](docs/01-orbita.png)

| Planta, com os 24 setores | Vista do assento escolhido |
|---|---|
| ![Planta](docs/02-planta.png) | ![Do assento](docs/04-do-assento.png) |

| Pagamento simulado | No celular |
|---|---|
| ![Pagamento](docs/05-pagamento.png) | <img src="docs/06-celular.png" width="260"> |

## O que dá para fazer

- **Órbita 3D**: arraste para girar, role para aproximar. O giro automático para quando você mexe.
- **Planta**: visão de cima com o nome de cada setor. Clicar num setor leva a câmera até ele.
- **Do meu lugar**: a câmera vai para a altura dos olhos de quem está sentado na cadeira escolhida. Dá para olhar em volta (arrastar, setas do teclado) e dar zoom.
- **23.284 cadeiras**, cada uma clicável, em 24 setores e 2 anéis (inferior e superior), com 4 categorias de preço.
- **Lugares juntos**: escolha quantas pessoas e o setor, e o site procura uma fila com cadeiras vizinhas, perto do centro.
- **Lotes por evento**: cada jogo tem 3 lotes que vendem em sequência; quando um lote acaba, o preço sobe (por exemplo +20%, +45%). O painel mostra quantos faltam para o próximo.
- **Reserva de 5 minutos**: ao reservar, os lugares ficam seus; se o tempo acaba, voltam para a venda.
- **Conta e histórico**: cadastro, login e "Meus ingressos" (com botão para rever o campo do seu lugar).
- Se outra pessoa levar uma cadeira que você tinha escolhido, ela sai da sua seleção com um aviso (o site consulta a ocupação a cada 10 s).

## Como rodar

Precisa de **Python 3.11+**. Não precisa de Node, banco instalado nem internet (o Three.js e as fontes já estão na pasta).

```bash
# 1. entre na pasta do projeto
cd Arena_3D_Ingressos

# 2. crie e ative o ambiente virtual
python -m venv .venv
.venv\Scripts\activate          # Windows (PowerShell)
# source .venv/bin/activate     # Linux / macOS

# 3. instale as dependências
pip install -r requirements.txt

# 4. suba o servidor (API + site, tudo na mesma porta)
python -m uvicorn app.main:app --reload
```

Abra **http://127.0.0.1:8000**. Na primeira execução o banco `arena.db` é criado e preenchido sozinho (estádio, 3 eventos e vendas fictícias). A documentação interativa da API fica em **http://127.0.0.1:8000/api/docs**.

Para começar do zero, pare o servidor e apague `arena.db`.

### Testes

```bash
pip install -r requirements-dev.txt
python -m pytest -q
```

São 24 testes automatizados (cadastro, login, tokens adulterados, preço calculado no servidor, virada de lote, reserva expirada, venda dupla, 10 pessoas disputando a mesma cadeira ao mesmo tempo…).

## Como funciona

```
Navegador (HTML + JS + Three.js)  ──HTTP/JSON──►  FastAPI  ──SQLAlchemy──►  SQLite (arena.db)
        │                                            │
        └── desenha o estádio a partir de            └── serve também a pasta frontend/
            /api/estadio/layout                          (um servidor só, sem CORS)
```

- **Uma única fonte da verdade para o estádio** (`app/layout.py`): a mesma geometria gera as 23.284 linhas da tabela `assentos` e o JSON que o navegador usa para desenhar. Assim o que você clica no 3D é exatamente a linha do banco.
- **3D leve**: cada setor é um único `InstancedMesh` (milhares de cadeiras em poucas chamadas de desenho). Clicar usa *raycasting* contra as cadeiras e contra a arquibancada, então uma cadeira escondida atrás de outra não é escolhida por engano.
- **Primeiro clique aproxima, segundo escolhe**: de longe uma cadeira tem 2 pixels. Se a câmera está longe, o clique leva até o setor; já perto, ele seleciona.
- **Front-end sem framework**: JavaScript puro com módulos ES (`js/`), separado em estádio (3D), interface e comunicação com a API.

### Modelo do banco

![Modelo ER](docs/modelo-er.png)

Consultas de exemplo (vendas por lote, ocupação por setor, receita por categoria…) em [`docs/consultas.sql`](docs/consultas.sql).

### Decisões que valem explicar

| Decisão | Por quê |
|---|---|
| **Preço calculado só no servidor** (preço-base da categoria × multiplicador do lote) | O navegador só mostra uma estimativa. Se alguém alterar o valor na requisição, ele é ignorado. |
| **Dinheiro em centavos inteiros** | Evita erro de arredondamento de `float`. |
| **`UNIQUE (evento_id, assento_id)` em `ingressos`** | O próprio banco impede vender a mesma cadeira duas vezes, mesmo que o código tenha um bug. |
| **Transação de escrita `BEGIN IMMEDIATE`** (SQLite) | Duas compras simultâneas não conseguem passar pela checagem "está livre?" ao mesmo tempo. Há testes de concorrência que falham se isso for removido. |
| **Lotes vendidos em ordem** | O ingresso nº *k* de uma compra pega o lote da posição `vendidos + k`. Uma compra que cruza a fronteira de lotes é cobrada certo, ingresso a ingresso. |
| **Reserva com prazo** | Os lugares ficam presos por 5 min e são liberados sozinhos se não houver pagamento. Um novo carrinho no mesmo evento substitui o anterior. |
| **Reserva de outra pessoa responde 404** | Não revela que o código existe. |
| **Senha com PBKDF2-SHA256 (600 mil iterações)** e **JWT HS256** | Só biblioteca padrão para a senha. O token só aceita HS256 (tokens `alg=none` ou assinados com outra chave são recusados). |
| **Login sem revelar se o e-mail existe** | A mensagem de erro é a mesma para e-mail errado e senha errada. |

### API

| Método e rota | Para quê |
|---|---|
| `GET /api/estadio/layout` | Geometria do estádio (setores, categorias, cadeiras) |
| `GET /api/eventos`, `GET /api/eventos/{id}` | Jogos, lote atual e quantos faltam |
| `GET /api/eventos/{id}/ocupacao` | Ids das cadeiras indisponíveis |
| `POST /api/auth/cadastro`, `/entrar`, `GET /api/auth/eu` | Conta |
| `POST /api/reservas` | Reserva 1 a 6 cadeiras (409 com a lista `indisponiveis` se alguém levou) |
| `GET /api/reservas/ativa?evento_id=` | Recupera a reserva em andamento (ex.: após recarregar a página) |
| `POST /api/reservas/{codigo}/pagar` | Pagamento simulado (Pix ou cartão), idempotente |
| `DELETE /api/reservas/{codigo}` | Cancela e libera as cadeiras |
| `GET /api/meus-ingressos` | Ingressos da pessoa logada |

## Estrutura

```
app/            API (FastAPI): rotas, modelos, regras de preço e lote, segurança, seed
  layout.py     geometria do estádio (fonte única)
  servicos.py   regras de negócio (lotes, preços, expiração)
tests/          24 testes (pytest)
frontend/       site estático
  js/estadio/   cena 3D (Three.js): arquibancadas, campo, câmera, seleção
  js/ui/        painel, janelas de conta/pagamento, avisos
docs/           prints, modelo ER, consultas SQL
```

## Limitações (de propósito, por ser um projeto de estudo)

- **Pagamento simulado.** Para cobrar de verdade seria preciso um provedor (Pix/cartão) com confirmação por *webhook*; o site nunca deveria tocar no número do cartão.
- **SQLite** serve para demonstração e um servidor só. Para muitos acessos, o caminho natural é PostgreSQL (o SQLAlchemy já abstrai quase tudo; a trava de venda dupla vira `UNIQUE` + transação ou `SELECT … FOR UPDATE`).
- **A expiração das reservas é verificada quando alguém usa a API**, não por uma rotina em segundo plano. Para produção: um *job* periódico.
- **Atualização da ocupação por consulta a cada 10 s**, não em tempo real. Daria para trocar por WebSocket/SSE.
- Sem confirmação de e-mail, recuperação de senha nem limite de tentativas de login.
- O estádio é uma **forma genérica** (retângulo arredondado, 2 anéis), não uma réplica de arena real. Testado no Chromium; ainda sem teste em Firefox/Safari ou em aparelhos reais.
- O segredo do token vem da variável `ARENA_SEGREDO` ou é gerado no arquivo `.segredo` (ignorado pelo Git). Em produção, defina a variável.

## Ideias para evoluir

- **Comparar vistas para vender mais**: ao escolher uma cadeira, mostrar lado a lado a vista dela e a de uma cadeira de categoria acima, com a diferença de preço (ideia vinda de um comentário num post do LinkedIn).
- Tempo real com WebSocket, painel de administração (criar eventos e lotes), QR Code no ingresso, mapa de calor de preços.
- Modelo 3D de estádio real importado (glTF) com a mesma tabela de cadeiras.

## Créditos e licenças de terceiros

- [Three.js](https://threejs.org) — licença MIT (`frontend/js/vendor/three/LICENSE-three.txt`).
- Fontes **Big Shoulders Display** e **Hanken Grotesk** — SIL Open Font License (cópias em `frontend/fonts/`).
- FastAPI, SQLAlchemy, Uvicorn e PyJWT, instalados via `pip`.

Código do projeto: escolha a licença que preferir ao publicar (por exemplo MIT).
