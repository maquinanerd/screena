SET default_transaction_read_only = on;
SET statement_timeout = '3min';
SET lock_timeout = '2s';

-- ============================================================================
-- simulacao-episodios-no-indice.sql — SO LEITURA. Devolve UMA celula JSON.
-- ============================================================================
-- Mede, no banco de producao, quantos episodios ficam no indice em cada corte de
-- votos da serie dona. Serve para o dono decidir ANTES de qualquer mudanca
-- (CLAUDE.md, secao 6: indexacao em massa e decisao humana).
--
-- `sem_procura` e o predicado do sitemap de episodios
-- (apps/web/src/server/seo/sitemap-index.ts) SEM o portao de procura: serie dona no
-- indice (slug canonico, titulo, localizacao D3, relevancia de 24/09 e decisao
-- efetiva), sinopse de 60+ caracteres, imagem propria e decisao propria. Bate com o
-- sitemap enquanto o portao de procura nao estiver no ar, ou com
-- CINERIE_EPISODE_GATE=off.
--
-- `com_procura` soma a regra de packages/config/src/episode-gate.ts: 1.000+ votos, ou
-- serie brasileira. Bate com o sitemap depois que ela entrar no ar.
--
-- Custo: uma varredura dos episodios, a mesma ordem de grandeza da contagem que o
-- proprio sitemap faz. Rodar UMA vez, fora do pico; o statement_timeout e o freio.
-- ============================================================================

WITH
ausencia AS MATERIALIZED (
  SELECT t.tipo,
         CASE WHEN (SELECT count(*) FROM (
                      SELECT 1 FROM page_indexability_decisions d
                       WHERE d.entity_type = t.tipo::"EntityType"
                         AND d.language_code = 'pt-BR' AND d.is_current
                       LIMIT 1000) a) >= 1000
              THEN 'noindex' ELSE 'index' END AS decisao_ausente
    FROM (VALUES ('tv'), ('episode')) AS t(tipo)
),
series AS MATERIALIZED (
  SELECT t.id, s.slug, COALESCE(t.vote_count_tmdb, 0) AS votos, t.last_air_date,
         EXISTS (SELECT 1 FROM tv_show_origin_countries c
                  WHERE c.tv_show_id = t.id AND c.country_code = 'BR') AS brasileira,
         EXISTS (SELECT 1 FROM tv_show_origin_countries c
                  WHERE c.tv_show_id = t.id AND c.country_code = 'US') AS americana,
         EXISTS (SELECT 1 FROM watch_availability w
                  WHERE w.entity_type = 'tv' AND w.entity_id = t.id
                    AND w.country_code = 'BR') AS oferta_br
    FROM tv_shows t
    JOIN slugs s ON s.entity_type = 'tv' AND s.entity_id = t.id
                AND s.language_code = 'pt-BR' AND s.is_canonical = true
    JOIN ausencia au ON au.tipo = 'tv'
   WHERE BTRIM(t.name_original) <> ''
     AND NOT (
       s.slug ~ '^tmdb-[0-9]+$'
       AND NOT EXISTS (
         SELECT 1 FROM entity_translations et
          WHERE et.entity_type = 'tv' AND et.entity_id = t.id
            AND et.language_code = ANY (ARRAY['pt-BR', 'pt'])
            AND ((BTRIM(COALESCE(et.title, '')) <> ''
                  AND BTRIM(COALESCE(et.title, '')) <> BTRIM(COALESCE(t.name_original, '')))
              OR BTRIM(COALESCE(et.summary, '')) <> ''
              OR BTRIM(COALESCE(et.meta_description, '')) <> '')
       )
     )
     AND COALESCE((SELECT d.decision::text FROM page_indexability_decisions d
                    WHERE d.entity_type = 'tv' AND d.entity_id = t.id
                      AND d.language_code = 'pt-BR' AND d.is_current = true
                    LIMIT 1), au.decisao_ausente) = 'index'
),
-- O portao de relevancia de 24/09, com os fatos ja lidos acima.
series_no_indice AS MATERIALIZED (
  SELECT * FROM series WHERE votos >= 500 OR brasileira OR americana OR oferta_br
),
por_serie AS MATERIALIZED (
  SELECT e.tv_show_id AS id, count(*) AS eps,
         count(*) FILTER (WHERE e.air_date BETWEEN current_date - 90 AND current_date)  AS eps_90d,
         count(*) FILTER (WHERE e.air_date BETWEEN current_date - 365 AND current_date) AS eps_365d
    FROM episodes e
    JOIN series_no_indice si ON si.id = e.tv_show_id
    JOIN seasons se ON se.id = e.season_id
    JOIN ausencia au ON au.tipo = 'episode'
   WHERE se.season_number >= 1 AND e.episode_number >= 1
     AND char_length(BTRIM(COALESCE(e.overview, ''), E' \t\r\n')) >= 60
     AND BTRIM(COALESCE(e.still_path, '')) <> ''
     AND COALESCE((SELECT d.decision::text FROM page_indexability_decisions d
                    WHERE d.entity_type = 'episode' AND d.entity_id = e.id
                      AND d.language_code = 'pt-BR' AND d.is_current = true
                    LIMIT 1), au.decisao_ausente) = 'index'
   GROUP BY e.tv_show_id
),
base AS MATERIALIZED (
  SELECT si.slug, si.votos, si.brasileira, si.americana, si.oferta_br, si.last_air_date,
         p.eps, p.eps_90d, p.eps_365d
    FROM por_serie p JOIN series_no_indice si ON si.id = p.id
)
SELECT json_build_object(
  'gerado_em', now(),
  'sem_procura', (SELECT json_build_object('episodios', sum(eps), 'series', count(*),
                                    'exibidos_90d', sum(eps_90d), 'exibidos_365d', sum(eps_365d)) FROM base),
  'com_procura', (SELECT json_build_object('episodios', sum(eps), 'series', count(*),
                                    'exibidos_90d', sum(eps_90d), 'exibidos_365d', sum(eps_365d))
                    FROM base WHERE votos >= 1000 OR brasileira),
  'corte', (
    SELECT json_agg(json_build_array(v.n,
             (SELECT COALESCE(sum(eps), 0) FROM base WHERE votos >= v.n),
             (SELECT count(*) FROM base WHERE votos >= v.n),
             (SELECT COALESCE(sum(eps), 0) FROM base WHERE votos >= v.n AND brasileira),
             (SELECT count(*) FROM base WHERE votos >= v.n AND brasileira),
             (SELECT COALESCE(sum(eps_365d), 0) FROM base WHERE votos >= v.n)) ORDER BY v.n)
      FROM (VALUES (0), (1), (10), (20), (50), (100), (200), (300), (500), (1000), (1500),
                   (2000), (3000), (5000)) AS v(n)
  ),
  'corte_colunas', json_build_array('votos_min', 'episodios', 'series', 'episodios_br', 'series_br', 'exibidos_365d'),
  'maiores', (SELECT json_agg(json_build_array(slug, eps, votos, brasileira) ORDER BY eps DESC)
                FROM (SELECT * FROM base ORDER BY eps DESC LIMIT 25) m),
  'brasileiras_mais_votadas', (SELECT json_agg(json_build_array(slug, eps, votos) ORDER BY votos DESC)
                FROM (SELECT * FROM base WHERE brasileira ORDER BY votos DESC LIMIT 40) b)
) AS simulacao;
