-- Consultas de exemplo para o banco da Arena Planalto (SQLite).
-- Como rodar: abra o arquivo arena.db (criado quando o servidor sobe pela primeira vez)
-- no "DB Browser for SQLite" e cole uma consulta por vez.
-- Valores em dinheiro ficam em CENTAVOS (inteiros); aqui dividimos por 100 só para exibir.

-- 1) Ingressos vendidos e arrecadação por lote de cada evento.
--    Mostra como o preço sobe a cada lote (multiplicador_pct).
--    (Um ingresso só existe enquanto a reserva está ATIVA ou PAGA, então a contagem já é a de lugares ocupados.)
SELECT e.titulo,
       l.nome                                AS lote,
       l.multiplicador_pct                   AS percentual_do_preco,
       COUNT(i.id)                           AS ingressos,
       ROUND(COALESCE(SUM(i.preco_centavos), 0) / 100.0, 2) AS arrecadado_reais
FROM lotes l
JOIN eventos e        ON e.id = l.evento_id
LEFT JOIN ingressos i ON i.lote_id = l.id
GROUP BY e.id, l.id
ORDER BY e.id, l.ordem;

-- 2) Ocupação por setor em um evento (troque o 1 pelo id do evento).
SELECT s.codigo,
       s.nome,
       s.total                                          AS lugares,
       COUNT(i.id)                                      AS ocupados,
       ROUND(100.0 * COUNT(i.id) / s.total, 1)          AS ocupacao_pct
FROM setores s
JOIN assentos a       ON a.setor_id = s.id
LEFT JOIN ingressos i ON i.assento_id = a.id AND i.evento_id = 1
GROUP BY s.id
ORDER BY ocupacao_pct DESC;

-- 3) Arrecadação por categoria (Premium, Inferior, Superior, Popular) no evento 1.
SELECT c.nome                                        AS categoria,
       COUNT(i.id)                                   AS ingressos,
       ROUND(SUM(i.preco_centavos) / 100.0, 2)       AS arrecadado_reais,
       ROUND(AVG(i.preco_centavos) / 100.0, 2)       AS preco_medio_reais
FROM ingressos i
JOIN assentos a    ON a.id = i.assento_id
JOIN setores s     ON s.id = a.setor_id
JOIN categorias c  ON c.id = s.categoria_id
WHERE i.evento_id = 1
GROUP BY c.id
ORDER BY arrecadado_reais DESC;

-- 4) Compras de cada pessoa (só reservas pagas), da maior para a menor.
SELECT u.nome,
       u.email,
       COUNT(DISTINCT r.id)                          AS compras,
       COUNT(i.id)                                   AS ingressos,
       ROUND(SUM(i.preco_centavos) / 100.0, 2)       AS total_reais
FROM usuarios u
JOIN reservas r  ON r.usuario_id = u.id AND r.status = 'PAGA'
JOIN ingressos i ON i.reserva_id = r.id
GROUP BY u.id
ORDER BY total_reais DESC;

-- 5) Reservas por situação. ATIVA com expira_em no passado será marcada como
--    EXPIRADA na próxima chamada da API (o código libera os lugares).
SELECT status, COUNT(*) AS quantidade
FROM reservas
GROUP BY status;

-- 6) Lugares ainda livres no evento 1 dentro de um setor (exemplo: INF-N2).
SELECT a.fila, a.numero
FROM assentos a
JOIN setores s ON s.id = a.setor_id AND s.codigo = 'INF-N2'
WHERE NOT EXISTS (
    SELECT 1 FROM ingressos i
    WHERE i.assento_id = a.id AND i.evento_id = 1
)
ORDER BY a.fila, a.numero
LIMIT 20;

-- 7) Prova de que o banco impede venda dupla: esta inserção FALHA com
--    "UNIQUE constraint failed: ingressos.evento_id, ingressos.assento_id"
--    se o assento 1 já tiver ingresso no evento 1. (Descomente para testar.)
-- INSERT INTO ingressos (codigo, reserva_id, evento_id, assento_id, lote_id, preco_centavos)
-- SELECT 'TESTE-DUPLO', reserva_id, evento_id, assento_id, lote_id, preco_centavos
-- FROM ingressos WHERE evento_id = 1 LIMIT 1;
