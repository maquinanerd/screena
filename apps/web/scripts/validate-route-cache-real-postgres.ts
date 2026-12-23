/**
 * validate-route-cache-real-postgres.ts — CACHE E VOLUME DE CONSULTA das rotas
 * publicas, contra PostgreSQL 16 REAL efemero e Next.js REAL.
 *
 * FERRAMENTA DE DESENVOLVIMENTO DESCARTAVEL. Nao roda no render/build/producao.
 *
 * ============================================================================
 * O QUE ESTE ARQUIVO PROVA, E POR QUE NADA DISSO PODE SER `grep`
 * ============================================================================
 * A tarefa que originou este script mede SUCESSO EM RELOGIO. As tres provas
 * abaixo sao as unicas que um teste pode dar sem sair da maquina; a quarta (o
 * tempo contra producao, depois do deploy) e humana e esta no relatorio.
 *
 *  1. CABECALHO POR CLASSE, emitido por um Next de verdade. Nenhuma linha deste
 *     repositorio escreve `Cache-Control` de pagina: `no-store` e o default do
 *     Next para resposta nao cacheada, e `s-maxage=N` e o default para resposta
 *     cacheada. Este script mede os DOIS na mesma instalacao, no mesmo processo
 *     — e e assim que a afirmacao "o header e consequencia, nao causa" deixa de
 *     ser opiniao.
 *
 *  2. ISR DE VERDADE nas rotas de ficha. A segunda leitura da MESMA URL tem de
 *     vir do cache: `age` presente, ou `x-nextjs-cache: HIT`, e um tempo
 *     visivelmente menor. Header novo nao e tempo — por isso as duas coisas sao
 *     exigidas juntas.
 *
 *  3. VOLUME DE CONSULTA. O PostgreSQL conta as linhas devolvidas por
 *     `pg_stat_statements`... que exige extensao. Em vez disso este script usa o
 *     que ja existe e e exato: `pg_stat_database.tup_returned` /
 *     `tup_fetched` do banco efemero, medidos ANTES e DEPOIS de UMA
 *     requisicao. Com o catalogo semeado grande, o defeito antigo (ler tudo
 *     para mostrar 24) aparece como um numero na casa das dezenas de milhares.
 *
 *  4. MEMORIA DE VITRINE (`src/server/surface-cache.ts`), num segundo Next com ela
 *     ligada: a segunda visita nao refaz as consultas do catalogo, e uma materia
 *     retirada do ar some na visita seguinte mesmo assim. As provas 1 a 3 rodam com
 *     ela DESLIGADA: medem o que a pagina custa quando a memoria esta vazia.
 *
 * Uso: pnpm --filter @screena/web validate:route-cache
 * Pre-requisito: `pnpm build` (o script sobe `next start` sobre o build atual).
 */

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import EmbeddedPostgres from "embedded-postgres";
import { runChild } from "@screena/db/async-child-process";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(scriptDir, "..");
const repoRoot = path.resolve(webDir, "..", "..");
const dbDir = path.join(repoRoot, "packages", "db");
const dbSchema = path.join(dbDir, "prisma", "schema.prisma");
const dbRequire = createRequire(path.join(dbDir, "package.json"));
const webRequire = createRequire(path.join(webDir, "package.json"));

const LANGUAGE = "pt-BR";

/** Slug da ficha usada nas provas de ISR (semeado por `seedCatalog`). */
const SLUG = "filme-1";

/** Slug da ficha de SERIE usada nas provas de render (semeado por `seedCatalog`). */
const SERIES_SLUG = "serie-1";

/**
 * Episodios da temporada 1 de `SERIES_SLUG` (semeados por `seedSeasonGuide`): o
 * guia de temporadas precisa estar NA pagina para que as provas de render da
 * ficha de serie o medam. Titulo e sinopse saem destas duas funcoes, e o SQL do
 * seed monta o MESMO texto.
 */
const GUIDE_EPISODE_COUNT = 40;
const GUIDE_TITLE_PREFIX = "Episodio ";
const GUIDE_TITLE_SUFFIX = " do guia";
const GUIDE_OVERVIEW_PREFIX = "Sinopse inteira do episodio ";
const GUIDE_OVERVIEW_SUFFIX = " do guia de temporadas, sem corte.";
const guideEpisodeTitle = (n: number): string => `${GUIDE_TITLE_PREFIX}${n}${GUIDE_TITLE_SUFFIX}`;
const guideEpisodeOverview = (n: number): string =>
  `${GUIDE_OVERVIEW_PREFIX}${n}${GUIDE_OVERVIEW_SUFFIX}`;

/**
 * A colisao de slug entre as verticais, reproduzida do caso real `the-passage`:
 * existe o filme E a serie com esse slug canonico pt-BR em producao.
 *
 * E o unico cenario em que adivinhar a vertical pelo slug NAO da 404 — da 200
 * com a obra errada. Sem estas linhas, um bloco que chutasse "filme" passaria
 * em todas as outras provas.
 */
const COLLISION_SLUG = "the-passage";
const COLLISION_MOVIE_TMDB_ID = 990001;
const COLLISION_TV_TMDB_ID = 990002;
const COLLISION_MOVIE_TITLE = "A Passagem (filme)";
const COLLISION_TV_TITLE = "A Passagem (serie)";

/**
 * Tamanho do catalogo semeado.
 *
 * 6.000 filmes e 3.000 series NAO e capricho: com 129 titulos (o tamanho de
 * producao ate 2026-08) a diferenca entre "ler o catalogo" e "ler a pagina" e
 * invisivel. O defeito so tem sombra quando o catalogo e grande — que e
 * exatamente por que ele viveu tanto tempo sem ser visto.
 */
const MOVIE_COUNT = 6_000;
const SERIES_COUNT = 3_000;
const PERSON_COUNT = 3_000;

/**
 * Materias no ar. Producao tinha 8.441 em 14/12/2026, e a listagem carregava TODAS
 * a cada visita para mostrar 24 — com este validador verde, porque ele nao semeava
 * materia nenhuma. Tem de ficar acima de `MAX_ROWS_PER_LISTING_REQUEST`: e isso que
 * faz a prova de volume reprovar quem voltar a ler todas.
 */
const ARTICLE_COUNT = 4_000;

/**
 * Teto de linhas lidas do banco por UMA requisicao de listagem.
 *
 * O numero nao e uma meta de performance — e um LIMITE ESTRUTURAL. Uma
 * listagem exibe 24 cards; ler 2.000 linhas ja denuncia que alguem voltou a
 * varrer a tabela. Com o defeito antigo de pe, `/pt/filmes/` sozinha devolvia
 * mais de 18 mil linhas neste mesmo cenario.
 */
const MAX_ROWS_PER_LISTING_REQUEST = 2_000;

interface CheckResult {
  readonly n: number;
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}
const results: CheckResult[] = [];
let counter = 0;
function record(name: string, ok: boolean, detail: string): void {
  counter += 1;
  results.push({ n: counter, name, ok, detail });
  console.log(`[${ok ? "PASS" : "FAIL"}] ${counter}. ${name} — ${detail}`);
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function prismaBin(): string {
  const pkgPath = dbRequire.resolve("prisma/package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
    bin: string | Record<string, string>;
  };
  const rel = typeof pkg.bin === "string" ? pkg.bin : pkg.bin.prisma;
  return path.join(path.dirname(pkgPath), rel);
}

interface Sql {
  q: <T>(sql: string) => Promise<T[]>;
  x: (sql: string) => Promise<number>;
}

/** Escapa literal de texto para SQL gerado (fixture, nunca entrada de usuario). */
function lit(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Semeia um catalogo GRANDE com titulo, slug canonico, traducao pt-BR e arte.
 *
 * Tudo em `INSERT ... SELECT generate_series`: 12 mil linhas uma a uma levariam
 * minutos e o script deixaria de ser rodavel na revisao.
 */
async function seedCatalog(sql: Sql): Promise<void> {
  await sql.x(`
    INSERT INTO movies (tmdb_id, title_original, release_date, status, vote_count_tmdb,
                        poster_path, backdrop_path, popularity, created_at, updated_at)
    SELECT g,
           'Filme ' || lpad(g::text, 6, '0'),
           DATE '2020-01-01' + ((g % 2000))::int,
           'Released',
           1000 + (g % 5000),
           '/poster-' || g || '.jpg',
           '/backdrop-' || g || '.jpg',
           (g % 100)::numeric,
           now(), now()
    FROM generate_series(1, ${MOVIE_COUNT}) AS g
  `);
  await sql.x(`
    INSERT INTO tv_shows (tmdb_id, name_original, first_air_date, status, vote_count_tmdb,
                          poster_path, backdrop_path, popularity, created_at, updated_at)
    SELECT g,
           'Serie ' || lpad(g::text, 6, '0'),
           DATE '2019-01-01' + ((g % 2000))::int,
           'Returning Series',
           1000 + (g % 5000),
           '/poster-tv-' || g || '.jpg',
           '/backdrop-tv-' || g || '.jpg',
           (g % 100)::numeric,
           now(), now()
    FROM generate_series(1, ${SERIES_COUNT}) AS g
  `);
  await sql.x(`
    INSERT INTO people (tmdb_id, name, known_for_department, profile_path, created_at, updated_at)
    SELECT g, 'Pessoa ' || lpad(g::text, 6, '0'), 'Acting', '/profile-' || g || '.jpg', now(), now()
    FROM generate_series(1, ${PERSON_COUNT}) AS g
  `);

  for (const [type, table, prefix] of [
    ["movie", "movies", "filme"],
    ["tv", "tv_shows", "serie"],
    ["person", "people", "pessoa"],
  ] as const) {
    await sql.x(`
      INSERT INTO slugs (entity_type, entity_id, language_code, slug, is_canonical,
                         created_at, updated_at)
      SELECT '${type}'::"EntityType", e.id, ${lit(LANGUAGE)},
             '${prefix}-' || e.id, true, now(), now()
      FROM ${table} e
    `);
    await sql.x(`
      INSERT INTO entity_translations (entity_type, entity_id, language_code, title, summary,
                                       created_at, updated_at)
      SELECT '${type}'::"EntityType", e.id, ${lit(LANGUAGE)},
             'Titulo ${prefix} ' || e.id,
             'Sinopse editorial em portugues para ${prefix} ' || e.id || '.',
             now(), now()
      FROM ${table} e
    `);
  }

  await seedRecommendationsAndSlugCollision(sql);
  await seedSeasonGuide(sql);
  await seedNews(sql);
}

/** `ARTICLE_COUNT` materias no ar, a nº 1 a mais recente, cada uma ligada a uma obra. */
async function seedNews(sql: Sql): Promise<void> {
  await sql.x(`
    INSERT INTO articles (category, author_name, published_at, read_time_minutes, ai_assisted,
                          license_status, display_allowed, payload_document_id,
                          created_at, updated_at)
    SELECT 'Cinema', CASE WHEN g % 4 = 0 THEN 'Ana Souza' ELSE 'Redacao Cinerie' END,
           TIMESTAMP '2026-01-01' - g * INTERVAL '1 hour', 3, false,
           'official', true, 'semente-' || g, now(), now()
    FROM generate_series(1, ${ARTICLE_COUNT}) AS g
  `);
  await sql.x(`
    INSERT INTO article_translations (article_id, language_code, slug, title, deck, body,
                                      review_status, index_status, published_at,
                                      created_at, updated_at)
    SELECT a.id, ${lit(LANGUAGE)}, 'materia-' || n.g, 'Materia semeada ' || n.g,
           'Linha fina da materia ' || n.g || '.', repeat('Corpo da materia semeada. ', 60),
           'published', 'index', a.published_at, now(), now()
    FROM articles a
    CROSS JOIN LATERAL (SELECT replace(a.payload_document_id, 'semente-', '')::int AS g) n
    WHERE a.payload_document_id LIKE 'semente-%'
  `);
  await sql.x(`
    INSERT INTO entity_news_links (article_id, entity_type, entity_id, created_at)
    SELECT a.id, 'movie'::"EntityType", m.id, now()
    FROM articles a
    JOIN movies m ON m.tmdb_id = replace(a.payload_document_id, 'semente-', '')::int
    WHERE a.payload_document_id LIKE 'semente-%'
  `);
}

/**
 * A temporada 1 de `SERIES_SLUG`, com `GUIDE_EPISODE_COUNT` episodios.
 *
 * POR QUE ISTO PRECISA EXISTIR. O guia de temporadas e a parte PESADA da ficha de
 * serie: medido em producao em 15/09/2026, cada episodio custava 887 bytes de
 * HTML e 1.345 bytes de payload RSC. Sem temporada no seed, as provas de render
 * da ficha de serie passavam com o guia ausente — e nada media o que ele pesa.
 */
async function seedSeasonGuide(sql: Sql): Promise<void> {
  await sql.x(`
    INSERT INTO seasons (tv_show_id, season_number, name, air_date, episode_count,
                         created_at, updated_at)
    SELECT s.entity_id, 1, 'Temporada 1', DATE '2019-01-01', ${GUIDE_EPISODE_COUNT}, now(), now()
    FROM slugs s
    WHERE s.entity_type = 'tv' AND s.language_code = ${lit(LANGUAGE)}
      AND s.slug = ${lit(SERIES_SLUG)}
  `);
  await sql.x(`
    INSERT INTO episodes (season_id, tv_show_id, episode_number, name, overview, air_date,
                          runtime_minutes, still_path, created_at, updated_at)
    SELECT se.id, se.tv_show_id, g,
           ${lit(GUIDE_TITLE_PREFIX)} || g || ${lit(GUIDE_TITLE_SUFFIX)},
           ${lit(GUIDE_OVERVIEW_PREFIX)} || g || ${lit(GUIDE_OVERVIEW_SUFFIX)},
           DATE '2019-01-01' + g, 45, '/still-guia-' || g || '.jpg', now(), now()
    FROM seasons se
    JOIN slugs s ON s.entity_type = 'tv' AND s.entity_id = se.tv_show_id
      AND s.language_code = ${lit(LANGUAGE)} AND s.slug = ${lit(SERIES_SLUG)}
    CROSS JOIN generate_series(1, ${GUIDE_EPISODE_COUNT}) AS g
    WHERE se.season_number = 1
  `);
}

/**
 * O payload RSC que o Next embute no HTML (`self.__next_f.push([1, "..."])`),
 * decodificado: o texto que o React le para hidratar a pagina.
 */
function decodeFlight(html: string): string {
  return [...html.matchAll(/<script>self\.__next_f\.push\((\[1,[\s\S]*?\])\)<\/script>/g)]
    .map((match) => (JSON.parse(match[1] ?? '[1,""]') as [number, string])[1])
    .join("");
}

/**
 * Semeia o dataset do bloco "Mais como este" NA VERTICAL SERIE, mais a colisao
 * de slug entre filme e serie.
 *
 * POR QUE ISTO PRECISA EXISTIR. Ate 2026-08-28 o bloco montava
 * `` `/pt/filmes/${slug}/` `` com o segmento cravado. Na ficha de filme ninguem
 * via (recomendado de filme e filme); na ficha de serie TODO card apontava para
 * `/pt/filmes/`, em 32.889 paginas indexaveis, e os alvos eram series.
 *
 * A COLISAO e a parte que um teste ingenuo perde. Em producao existem o filme
 * `the-passage` E a serie `the-passage`, os dois com slug canonico pt-BR. Uma
 * implementacao que adivinhe a vertical pelo slug nao da 404 ali: da **200 com
 * a obra errada**. Por isso o cenario semeia os dois lados e a prova exige que
 * o card da serie va para `/pt/series/` COM o `/pt/filmes/` existindo.
 */
async function seedRecommendationsAndSlugCollision(sql: Sql): Promise<void> {
  // Os dois lados da colisao, fora da faixa do catalogo semeado.
  await sql.x(`
    INSERT INTO movies (tmdb_id, title_original, release_date, status, vote_count_tmdb,
                        poster_path, backdrop_path, popularity, created_at, updated_at)
    VALUES (${COLLISION_MOVIE_TMDB_ID}, 'The Passage (filme)', DATE '2019-01-10', 'Released',
            1200, '/poster-passage-movie.jpg', '/backdrop-passage-movie.jpg', 10, now(), now())
  `);
  await sql.x(`
    INSERT INTO tv_shows (tmdb_id, name_original, first_air_date, status, vote_count_tmdb,
                          poster_path, backdrop_path, popularity, created_at, updated_at)
    VALUES (${COLLISION_TV_TMDB_ID}, 'The Passage (serie)', DATE '2019-01-14', 'Ended',
            1300, '/poster-passage-tv.jpg', '/backdrop-passage-tv.jpg', 11, now(), now())
  `);

  // MESMO slug, verticais diferentes — e os dois canonicos. O schema permite,
  // porque a unicidade e por (entity_type, language_code, slug).
  await sql.x(`
    INSERT INTO slugs (entity_type, entity_id, language_code, slug, is_canonical, created_at, updated_at)
    SELECT 'movie'::"EntityType", m.id, ${lit(LANGUAGE)}, ${lit(COLLISION_SLUG)}, true, now(), now()
    FROM movies m WHERE m.tmdb_id = ${COLLISION_MOVIE_TMDB_ID}
  `);
  await sql.x(`
    INSERT INTO slugs (entity_type, entity_id, language_code, slug, is_canonical, created_at, updated_at)
    SELECT 'tv'::"EntityType", t.id, ${lit(LANGUAGE)}, ${lit(COLLISION_SLUG)}, true, now(), now()
    FROM tv_shows t WHERE t.tmdb_id = ${COLLISION_TV_TMDB_ID}
  `);
  await sql.x(`
    INSERT INTO entity_translations (entity_type, entity_id, language_code, title, summary, created_at, updated_at)
    SELECT 'movie'::"EntityType", m.id, ${lit(LANGUAGE)}, ${lit(COLLISION_MOVIE_TITLE)},
           'Sinopse do filme homonimo.', now(), now()
    FROM movies m WHERE m.tmdb_id = ${COLLISION_MOVIE_TMDB_ID}
  `);
  await sql.x(`
    INSERT INTO entity_translations (entity_type, entity_id, language_code, title, summary, created_at, updated_at)
    SELECT 'tv'::"EntityType", t.id, ${lit(LANGUAGE)}, ${lit(COLLISION_TV_TITLE)},
           'Sinopse da serie homonima.', now(), now()
    FROM tv_shows t WHERE t.tmdb_id = ${COLLISION_TV_TMDB_ID}
  `);

  // As recomendacoes da ficha sob teste: series de verdade, mais a serie
  // homonima. `serie-1` e o slug semeado para o tv_show de id 1.
  await sql.x(`
    INSERT INTO title_recommendations
      (source_media_type, source_tmdb_id, kind, target_media_type, target_tmdb_id, position, created_at)
    SELECT 'tv', origem.tmdb_id, 'recommendation', 'tv', alvo.tmdb_id,
           row_number() OVER (ORDER BY alvo.id), now()
    FROM (
      SELECT t.id, t.tmdb_id FROM tv_shows t
      JOIN slugs s ON s.entity_id = t.id AND s.entity_type = 'tv'::"EntityType"
      WHERE s.slug = ${lit(SERIES_SLUG)} AND s.language_code = ${lit(LANGUAGE)}
    ) origem
    CROSS JOIN LATERAL (
      SELECT t2.id, t2.tmdb_id FROM tv_shows t2
      WHERE t2.id <> origem.id AND t2.tmdb_id <> ${COLLISION_TV_TMDB_ID}
      ORDER BY t2.id
      LIMIT 4
    ) alvo
  `);
  await sql.x(`
    INSERT INTO title_recommendations
      (source_media_type, source_tmdb_id, kind, target_media_type, target_tmdb_id, position, created_at)
    SELECT 'tv', t.tmdb_id, 'recommendation', 'tv', ${COLLISION_TV_TMDB_ID}, 99, now()
    FROM tv_shows t
    JOIN slugs s ON s.entity_id = t.id AND s.entity_type = 'tv'::"EntityType"
    WHERE s.slug = ${lit(SERIES_SLUG)} AND s.language_code = ${lit(LANGUAGE)}
  `);
}

/**
 * ============================================================================
 * COMO ESTE SCRIPT CONTA LINHAS, E POR QUE NAO DO JEITO OBVIO
 * ============================================================================
 * A primeira versao usou `pg_stat_user_tables` (e antes disso
 * `pg_stat_database`) lido ANTES e DEPOIS de uma requisicao. O numero MENTIU, e
 * a mentira era do tipo pior: passava. Medido nesta leva, a mesma arvore deu
 * 45.087.000 linhas para a home numa execucao e 0 na execucao seguinte.
 *
 * A causa e do Postgres, nao do teste: aquelas visoes sao alimentadas por um
 * acumulador que cada backend descarrega no fim de uma transacao, com intervalo
 * minimo de 1 s — e um backend OCIOSO pode segurar o que acumulou por ate 10 s.
 * A conexao que faz o trabalho e a do processo do Next, nao a nossa; ler
 * "antes" e "depois" da nossa conexao corre contra esse relogio. `0 linhas`
 * significava "ainda nao descarregou", e um teto de 2.000 aprova 0 sem
 * reclamar.
 *
 * `pg_stat_statements` nao tem esse problema: ele e atualizado no FIM DE CADA
 * STATEMENT, na tabela hash compartilhada, sem intervalo. E de quebra ele
 * guarda o texto da consulta — entao "alguma coisa esta varrendo alguma coisa"
 * vira o SQL exato do culpado.
 *
 * A extensao exige `shared_preload_libraries`, o que exige REINICIAR o cluster.
 * Por isso isto roda ANTES do Prisma existir: uma conexao `pg` crua, descartada
 * antes do restart. Reaproveitar a conexao do Prisma aqui nao funciona — ela
 * morre no restart, o erro e engolido pelo `catch`, e o script segue achando
 * que nao ha instrumento (medido nesta leva).
 *
 * Se a extensao nao estiver disponivel, o script REPROVA em vez de medir errado
 * — um instrumento que nao existe nao pode ser reportado como "passou".
 */
async function enableStatementStats(
  pg: EmbeddedPostgres,
  appUrl: string,
): Promise<boolean> {
  // SO `shared_preload_libraries` e o log aqui. As GUCs do modulo
  // (`pg_stat_statements.track`, `.max`) ainda NAO EXISTEM neste ponto — a
  // biblioteca so e carregada no proximo start, e `ALTER SYSTEM` sobre um
  // parametro desconhecido ERRA. Os defaults do modulo (`track = top`,
  // `max = 5000`) sao suficientes para o que este script mede.
  const settings = [
    "ALTER SYSTEM SET shared_preload_libraries = 'pg_stat_statements'",
    // Statement lento vai para o stderr do Postgres, que o `embedded-postgres`
    // encaminha para a saida deste script — util quando o teto estoura.
    "ALTER SYSTEM SET log_min_duration_statement = 400",
  ];
  try {
    const before = pg.getPgClient();
    await before.connect();
    for (const statement of settings) await before.query(statement);
    await before.end();

    await pg.stop();
    await pg.start();

    // `getPgClient()` aponta para o banco de MANUTENCAO. `CREATE EXTENSION` e
    // por banco: criada la, ela nao existe no banco que o app usa, e a chamada
    // a `pg_stat_statements_reset()` pelo Prisma morre com 42883 (medido nesta
    // leva). Por isso a conexao aqui e montada com a URL DO APP.
    // `pg` nao e dependencia direta de `apps/web` — `import("pg")` daqui falha.
    // O construtor vem do proprio cliente que o `embedded-postgres` fabrica.
    type RawClient = {
      connect: () => Promise<void>;
      query: <T>(sql: string) => Promise<{ rows: T[] }>;
      end: () => Promise<void>;
    };
    const ClientCtor = pg.getPgClient().constructor as unknown as new (config: {
      connectionString: string;
    }) => RawClient;
    const after = new ClientCtor({ connectionString: appUrl });
    await after.connect();
    await after.query("CREATE EXTENSION IF NOT EXISTS pg_stat_statements");
    const probe = await after.query<{ n: string }>(
      "SELECT count(*)::text AS n FROM pg_stat_statements",
    );
    await after.end();
    return probe.rows.length === 1;
  } catch (error) {
    console.error("[diag] pg_stat_statements indisponivel:", (error as Error).message);
    return false;
  }
}

interface StatementRows {
  /** Total de linhas devolvidas por TODOS os statements desde o reset. */
  total: number;
  /** As consultas que mais devolveram linha, ja resumidas para o log. */
  top: string;
}

async function resetStatementStats(sql: Sql): Promise<void> {
  await sql.q("SELECT pg_stat_statements_reset()::text AS ok");
}

async function readStatementStats(sql: Sql): Promise<StatementRows> {
  const rows = await sql.q<{ query: string; calls: bigint; rows: bigint }>(`
    SELECT query, calls, rows
    FROM pg_stat_statements
    WHERE query NOT LIKE '%pg_stat_statements%'
    ORDER BY rows DESC
  `);
  const total = rows.reduce((sum, row) => sum + Number(row.rows), 0);
  const top = rows
    .slice(0, 3)
    .filter((row) => Number(row.rows) > 0)
    .map(
      (row) =>
        `${Number(row.rows)} linhas em ${Number(row.calls)} chamada(s): ` +
        `${row.query.replace(/\s+/g, " ").slice(0, 160)}`,
    )
    .join("\n        ");
  return { total, top };
}

interface Probe {
  status: number;
  ms: number;
  cacheControl: string | null;
  age: string | null;
  nextCache: string | null;
  bytes: number;
}

async function probe(url: string, init: { redirect?: "follow" | "manual" } = {}): Promise<Probe> {
  const t0 = process.hrtime.bigint();
  const res = await fetch(url, {
    ...init,
    headers: { "user-agent": "cinerie-route-cache-validator" },
  });
  const body = await res.text();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return {
    status: res.status,
    ms,
    cacheControl: res.headers.get("cache-control"),
    age: res.headers.get("age"),
    nextCache: res.headers.get("x-nextjs-cache"),
    bytes: body.length,
  };
}

async function main(): Promise<void> {
  const pgPort = await freePort();
  const appPort = await freePort();
  const dataDir = mkdtempSync(path.join(tmpdir(), "cinerie-route-cache-pg-"));
  const dbName = "cinerie_route_cache";
  const url = `postgresql://postgres:postgres@127.0.0.1:${pgPort}/${dbName}?schema=public`;

  // Trava dura: este script NUNCA fala com banco que nao seja local descartavel.
  if (!/@127\.0\.0\.1:/.test(url) || !url.includes(dbName)) {
    throw new Error("abort: DATABASE_URL de validacao nao e local/descartavel");
  }

  const newPg = (utf8: boolean): EmbeddedPostgres =>
    new EmbeddedPostgres({
      databaseDir: dataDir,
      user: "postgres",
      password: "postgres",
      port: pgPort,
      persistent: true,
      initdbFlags: utf8 ? ["--encoding=UTF8", "--locale=C"] : [],
    });
  let pg = newPg(true);

  console.log(`\n=== Postgres efemero :${pgPort} | Next real :${appPort} | ${dbName} ===\n`);

  let started = false;
  let disconnect: (() => Promise<void>) | undefined;
  const servers: ChildProcess[] = [];

  try {
    try {
      await pg.initialise();
    } catch (e) {
      const reason = (e as Error).message.split("\n")[0] ?? "";
      // Caminho com caractere nao-ASCII derruba o `initdb --encoding=UTF8`.
      if (!/invalid byte sequence|encoding/i.test(reason)) throw e;
      rmSync(dataDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
      mkdirSync(dataDir, { recursive: true });
      pg = newPg(false);
      await pg.initialise();
    }
    await pg.start();
    started = true;
    await pg.createDatabase(dbName);

    // ANTES do Prisma: ligar a extensao exige reiniciar o cluster, e um restart
    // com o Prisma ja conectado mata a conexao dele em silencio.
    const statsOk = await enableStatementStats(pg, url);
    record(
      "instrumento de contagem disponivel (`pg_stat_statements`)",
      statsOk,
      statsOk
        ? "extensao ativa — a contagem de linhas por requisicao e exata"
        : "extensao INDISPONIVEL — sem instrumento, as provas de volume nao valem",
    );

    process.env.DATABASE_URL = url;
    const env = { ...process.env, DATABASE_URL: url };

    await runChild("node", [prismaBin(), "migrate", "deploy", "--schema", dbSchema], {
      env,
      stdio: "inherit",
      cwd: dbDir,
    });
    await runChild("node", [prismaBin(), "db", "seed", "--schema", dbSchema], {
      env,
      stdio: "inherit",
      cwd: dbDir,
    });

    const dbServer = (await import("@screena/db/server")) as {
      getPrismaClient: () => {
        $executeRawUnsafe: (sql: string) => Promise<number>;
        $queryRawUnsafe: <T>(sql: string) => Promise<T[]>;
      };
      disconnectPrisma: () => Promise<void>;
    };
    disconnect = dbServer.disconnectPrisma;
    const prisma = dbServer.getPrismaClient();
    const sql: Sql = {
      q: (s) => prisma.$queryRawUnsafe(s),
      x: (s) => prisma.$executeRawUnsafe(s),
    };

    console.log(`--- semeando catalogo (${MOVIE_COUNT} filmes / ${SERIES_COUNT} series) ---`);
    await seedCatalog(sql);
    // `ANALYZE` NAO e cosmetico. Num banco recem-carregado o planejador nao tem
    // estatistica nenhuma e escolhe planos que producao nunca usa (la o
    // autovacuum ja analisou ha muito). Sem esta linha, o script mede o
    // planejador cego — e um numero de tempo colhido assim nao diz nada sobre a
    // consulta que se quer avaliar.
    await sql.x("ANALYZE");
    record(
      "catalogo grande semeado",
      true,
      `${MOVIE_COUNT} filmes, ${SERIES_COUNT} series, ${PERSON_COUNT} pessoas, com slug e traducao; ${ARTICLE_COUNT} materias no ar`,
    );

    // A pagina gerada SOB DEMANDA e gravada ao lado do build, em
    // `.next/server/app/pt/filmes/<slug>.{html,meta,rsc}` — NAO em
    // `.next/cache`. Ela SOBREVIVE entre execucoes deste script: sem apagar, a
    // segunda rodada serve a ficha guardada na rodada anterior (com dados de
    // OUTRO banco efemero) e responde `x-nextjs-cache: STALE` sem
    // `Cache-Control`. A prova de cache passaria — ou reprovaria — por um
    // motivo que nao tem nada a ver com a mudanca sob teste.
    //
    // Apagar `.next/cache` inteiro NAO resolve e ainda quebra o ISR: aquele
    // diretorio guarda outra coisa (fetch cache, imagens), e foi medido nesta
    // leva que remove-lo faz a primeira resposta sair sem `Cache-Control`.
    for (const ext of ["html", "meta", "rsc"]) {
      rmSync(path.join(webDir, ".next", "server", "app", "pt", "filmes", `${SLUG}.${ext}`), {
        force: true,
      });
    }


    const nextBin = webRequire.resolve("next/dist/bin/next");
    const startNext = async (port: number, surfaceCache: "on" | "off"): Promise<string> => {
      const child = spawn("node", [nextBin, "start", "-p", String(port), "-H", "127.0.0.1"], {
        cwd: webDir,
        // O sinal de vida do screen-app (`instrumentation.ts`) grava UMA linha por
        // minuto em `service_heartbeats`. Este validador conta linha lida por
        // requisicao em `pg_stat_statements`: um sinal caindo dentro da janela de
        // medida entraria na conta sem ter nada a ver com a pagina.
        env: {
          ...env,
          NODE_ENV: "production",
          CINERIE_HEARTBEAT_DISABLED: "true",
          // Pelo mesmo motivo: o aquecimento do sitemap, 15 s depois da subida,
          // leria o catalogo dentro da janela de medida de outra rota.
          CINERIE_SITEMAP_WARMUP: "off",
          // O `<meta robots>` que se confere e o de PRODUCAO. Com a chave desligada,
          // toda pagina sai `noindex, nofollow` e a prova nao distinguiria nada.
          CINERIE_PUBLIC_INDEXING_ENABLED: "true",
          CINERIE_PUBLIC_SITE_URL: "https://cinerie.com",
          CINERIE_SURFACE_CACHE: surfaceCache,
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      // Antes da espera: se ela estourar, o `finally` ainda derruba este processo.
      servers.push(child);
      child.stdout?.on("data", (d: Buffer) => process.stdout.write(`[next] ${d}`));
      child.stderr?.on("data", (d: Buffer) => process.stderr.write(`[next] ${d}`));

      const origin = `http://127.0.0.1:${port}`;
      const deadline = Date.now() + 120_000;
      let up = false;
      while (Date.now() < deadline) {
        try {
          const res = await fetch(`${origin}/api/health/`);
          if (res.status < 500) {
            up = true;
            break;
          }
        } catch {
          /* ainda subindo */
        }
        await new Promise((r) => setTimeout(r, 700));
      }
      record(
        `Next.js real respondendo (memoria de vitrine: ${surfaceCache})`,
        up,
        up ? origin : "timeout 120s",
      );
      if (!up) throw new Error("next start nao respondeu");
      return origin;
    };
    const base = await startNext(appPort, "off");

    // ------------------------------------------------------------------ (1)
    // O CABECALHO E CONSEQUENCIA. A MESMA instalacao do Next, no MESMO
    // processo, emite os dois valores — e nenhum deles esta escrito no repo.
    const home = await probe(`${base}/pt/`);
    // A rota PRERENDERIZADA de prova era `/pt/termos/` ate 15/09/2026, quando os
    // documentos legais passaram a renderizar por requisicao (motivo (d) de
    // `route-cache-policy.ts`: o robots deles le a env de RUNTIME). As paginas que
    // continuam prerenderizadas sao os aliases de entrada, que respondem 308 — daí
    // `redirect: "manual"`: seguir o redirect mediria a listagem, que e dinamica.
    const alias = await probe(`${base}/filmes/`, { redirect: "manual" });
    record(
      "rota DINAMICA emite `no-store` sem uma linha nossa de Cache-Control",
      (home.cacheControl ?? "").includes("no-store"),
      `/pt/ -> ${home.cacheControl ?? "(ausente)"}`,
    );
    record(
      "rota PRERENDERIZADA emite `s-maxage` na MESMA instalacao — o header segue o modo de render",
      (alias.cacheControl ?? "").includes("s-maxage"),
      `/filmes/ -> ${alias.status} ${alias.cacheControl ?? "(ausente)"}`,
    );

    // ------------------------------------------------------------------ (2)
    // ISR de verdade na ficha: cabecalho cacheavel E tempo menor na segunda.
    const first = await probe(`${base}/pt/filmes/${SLUG}/`);
    const second = await probe(`${base}/pt/filmes/${SLUG}/`);
    const cacheable = (first.cacheControl ?? "").includes("s-maxage");
    record(
      "ficha de filme e CACHEAVEL (o `generateStaticParams` ligou o `revalidate`)",
      cacheable && first.status === 200,
      `status=${first.status} cache-control=${first.cacheControl ?? "(ausente)"}`,
    );
    const servedFromCache = second.age !== null || second.nextCache === "HIT";
    record(
      "a SEGUNDA leitura da ficha vem do cache — e nao so 'tem header novo'",
      servedFromCache,
      `age=${second.age ?? "(ausente)"} x-nextjs-cache=${second.nextCache ?? "(ausente)"} ` +
        `1a=${first.ms.toFixed(0)}ms 2a=${second.ms.toFixed(0)}ms`,
    );

    // ------------------------------------------------------------------ (3)
    // VOLUME. Uma requisicao, contador do Postgres antes e depois.
    const listagens: ReadonlyArray<readonly [string, string]> = [
      ["/pt/filmes/", "listagem de filmes"],
      ["/pt/series/", "listagem de series"],
      ["/pt/pessoas/", "listagem de pessoas"],
      ["/pt/noticias/", "listagem de noticias"],
      ["/pt/autores/", "listagem de autores"],
      ["/pt/autores/redacao-cinerie/", "pagina de autor"],
      ["/pt/", "home"],
    ];
    for (const [route, label] of listagens) {
      // Sem instrumento nao ha medida: a falha ja foi registrada na prova 1, e
      // seguir aqui produziria numeros inventados — ou um `abort` que o
      // relatorio confundiria com "passou".
      if (!statsOk) break;
      // Aquece: a primeira requisicao de uma rota paga compilacao/conexao, e o
      // que se quer medir e o regime, nao o boot.
      await probe(`${base}${route}`);
      await resetStatementStats(sql);
      const res = await probe(`${base}${route}`);
      const { total, top } = await readStatementStats(sql);
      const ok = res.status === 200 && total > 0 && total <= MAX_ROWS_PER_LISTING_REQUEST;
      record(
        `${label}: linhas lidas do banco em UMA requisicao`,
        ok,
        `${total} linhas (teto ${MAX_ROWS_PER_LISTING_REQUEST}); ` +
          `status=${res.status} tempo=${res.ms.toFixed(0)}ms` +
          (top === "" ? "" : `\n        ${top}`),
      );
    }

    // ------------------------------------------------------------------ (3b)
    // NOTICIAS: o banco escolhe as 24 e conta o resto. A prova de volume acima nao
    // diz se a pagina mostra as certas.
    const htmlNoticias = await (await fetch(`${base}/pt/noticias/`)).text();
    const linksDeMateria = htmlNoticias.matchAll(/href="\/pt\/noticias\/materia-(\d+)\/"/g);
    const mostradas = [...new Set([...linksDeMateria].map((m) => Number(m[1])))].sort(
      (a, b) => a - b,
    );
    record(
      "noticias: as 24 mais recentes, e nenhuma outra",
      JSON.stringify(mostradas) === JSON.stringify(Array.from({ length: 24 }, (_, i) => i + 1)),
      `materias na pagina: ${mostradas.join(",")}`,
    );
    const htmlAutores = await (await fetch(`${base}/pt/autores/`)).text();
    const textoAutores = htmlAutores.replace(/<!-- -->/g, "");
    const esperadoAna = `${ARTICLE_COUNT / 4} matérias`;
    const esperadoRedacao = `${ARTICLE_COUNT - ARTICLE_COUNT / 4} matérias`;
    record(
      "autores: a contagem de cada um e a do banco inteiro, nao a da listagem",
      textoAutores.includes(esperadoAna) && textoAutores.includes(esperadoRedacao),
      `procurado: "${esperadoAna}" e "${esperadoRedacao}"`,
    );

    // A PAGINA DO AUTOR, em paginas de 100. Ana assina uma materia a cada quatro:
    // a mais recente dela e a 4, a mais antiga e a ultima.
    const daAna = async (query: string) => {
      const res = await fetch(`${base}/pt/autores/ana-souza/${query}`);
      const html = await res.text();
      const ids = [...html.matchAll(/href="\/pt\/noticias\/materia-(\d+)\/"/g)].map((m) => Number(m[1]));
      return { status: res.status, html, ids: [...new Set(ids)] };
    };
    const paginasDaAna = ARTICLE_COUNT / 4 / 100;
    const primeira = await daAna("");
    const ultima = await daAna(`?pagina=${paginasDaAna}`);
    record(
      "pagina de autor: as 100 mais recentes dele na primeira, as 100 mais antigas na ultima",
      JSON.stringify(primeira.ids) === JSON.stringify(Array.from({ length: 100 }, (_, i) => (i + 1) * 4)) &&
        ultima.ids.length === 100 &&
        ultima.ids.at(-1) === ARTICLE_COUNT,
      `primeira: ${primeira.ids.length} (${primeira.ids[0]}..${primeira.ids.at(-1)}) | ` +
        `ultima: ${ultima.ids.length} (${ultima.ids[0]}..${ultima.ids.at(-1)})`,
    );
    const alem = await daAna(`?pagina=${paginasDaAna + 1}`);
    const invalida = await daAna("?pagina=abc");
    const robotsDe = (html: string) => /<meta name="robots" content="([^"]*)"/.exec(html)?.[1] ?? "(sem robots)";
    record(
      "pagina de autor: a primeira indexa, a numerada sai `noindex, follow`; acima da ultima ou invalida e 404",
      ultima.status === 200 &&
        robotsDe(primeira.html).startsWith("index, follow") &&
        robotsDe(ultima.html) === "noindex, follow" &&
        alem.status === 404 &&
        invalida.status === 404,
      `primeira: ${robotsDe(primeira.html)} | ultima: ${ultima.status} ${robotsDe(ultima.html)} | ` +
        `alem=${alem.status} invalida=${invalida.status}`,
    );

    // ENDERECO NA VERTICAL ERRADA: a serie pedida como filme vai para a serie; slug
    // que existe nas duas nunca desvia; slug que nao existe continua 404.
    const [serie] = await sql.q<{ slug: string }>(
      `SELECT s.slug FROM slugs s WHERE s.entity_type = 'tv' AND s.is_canonical
         AND NOT EXISTS (SELECT 1 FROM slugs f WHERE f.entity_type = 'movie' AND f.slug = s.slug)
       ORDER BY s.entity_id LIMIT 1`,
    );
    const desvio = async (caminho: string) => {
      const res = await fetch(`${base}${caminho}`, { redirect: "manual" });
      await res.arrayBuffer();
      return `${res.status} ${res.headers.get("location") ?? ""}`.trim();
    };
    const trocado = [await desvio(`/pt/filmes/${serie?.slug}/`), await desvio(`/pt/filmes/${serie?.slug}/`)];
    const nasDuas = [
      await desvio(`/pt/filmes/${COLLISION_SLUG}/`),
      await desvio(`/pt/series/${COLLISION_SLUG}/`),
    ];
    const semObra = await desvio("/pt/filmes/nao-existe-em-lugar-nenhum/");
    record(
      "serie pedida como filme: 308 direto para a serie, tambem na segunda visita",
      trocado.every((r) => r.startsWith("308 ") && r.endsWith(`/pt/series/${serie?.slug}/`)),
      trocado.join(" | "),
    );
    record(
      "slug nas DUAS verticais nao desvia, e o que nao existe continua 404",
      nasDuas.every((r) => r === "200") && semObra === "404",
      `${nasDuas.join(" | ")} | inexistente: ${semObra}`,
    );

    // ------------------------------------------------------------------ (3c)
    // A MEMORIA DE VITRINE, num Next com ela ligada.
    if (statsOk) {
      const guardado = await startNext(await freePort(), "on");
      await resetStatementStats(sql);
      await probe(`${guardado}/pt/`);
      const fria = await readStatementStats(sql);
      await resetStatementStats(sql);
      const segunda = await probe(`${guardado}/pt/`);
      const quente = await readStatementStats(sql);
      const filmesNaQuente = await sql.q<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM pg_stat_statements
         WHERE query NOT LIKE '%pg_stat_statements%' AND query ~ 'FROM movies|"movies"'`,
      );
      record(
        "memoria de vitrine: a SEGUNDA visita a home nao refaz as consultas do catalogo",
        segunda.status === 200 && (filmesNaQuente[0]?.n ?? -1) === 0 && quente.total < fria.total,
        `1a visita: ${fria.total} linhas | 2a: ${quente.total} linhas, ` +
          `${filmesNaQuente[0]?.n ?? "?"} consulta(s) em filmes | tempo=${segunda.ms.toFixed(0)}ms`,
      );

      // O limite que nao pode ceder: materia retirada do ar some na VISITA SEGUINTE,
      // com a memoria ligada e quente.
      const alvo = 'href="/pt/noticias/materia-1/"';
      const antes = (await (await fetch(`${guardado}/pt/`)).text()).includes(alvo);
      await sql.x(
        `UPDATE article_translations SET review_status = 'blocked' WHERE slug = 'materia-1'`,
      );
      const depois = (await (await fetch(`${guardado}/pt/`)).text()).includes(alvo);
      await sql.x(
        `UPDATE article_translations SET review_status = 'published' WHERE slug = 'materia-1'`,
      );
      record(
        "memoria de vitrine: materia RETIRADA some da home na visita seguinte",
        antes && !depois,
        `${alvo} antes=${antes ? "presente" : "AUSENTE"} depois=${depois ? "PRESENTE" : "ausente"}`,
      );

      // O SITEMAP COM A MEMORIA LIGADA, que e como ele roda em producao.
      const contagens = async (): Promise<number> =>
        (
          await sql.q<{ n: number }>(
            `SELECT COALESCE(SUM(calls), 0)::int AS n FROM pg_stat_statements
             WHERE query NOT LIKE '%pg_stat_statements%' AND query LIKE '%ROW_NUMBER() OVER (ORDER BY u.id)%'`,
          )
        )[0]?.n ?? -1;
      const pedirIndex = async () => {
        await resetStatementStats(sql);
        const resposta = await fetch(`${guardado}/sitemap.xml`);
        const xml = await resposta.text();
        return { status: resposta.status, arquivos: (xml.match(/<loc>/g) ?? []).length, contou: await contagens() };
      };
      const primeiroIndex = await pedirIndex();
      const segundoIndex = await pedirIndex();
      record(
        "sitemap: o index conta uma vez por tipo, e a segunda visita nao conta de novo",
        primeiroIndex.status === 200 &&
          segundoIndex.status === 200 &&
          primeiroIndex.arquivos > 0 &&
          segundoIndex.arquivos === primeiroIndex.arquivos &&
          primeiroIndex.contou === 6 &&
          segundoIndex.contou === 0,
        `1a: ${primeiroIndex.status}, ${primeiroIndex.arquivos} arquivos, ${primeiroIndex.contou} contagens | ` +
          `2a: ${segundoIndex.status}, ${segundoIndex.arquivos} arquivos, ${segundoIndex.contou} contagens`,
      );

      // A memoria guarda a contagem, nunca os enderecos: materia retirada some do arquivo.
      const noArquivo = async () =>
        (await (await fetch(`${guardado}/sitemaps/sitemap-pt-BR-news-1.xml`)).text()).includes(
          "/pt/noticias/materia-1/<",
        );
      const listada = await noArquivo();
      await sql.x(`UPDATE article_translations SET review_status = 'blocked' WHERE slug = 'materia-1'`);
      const aindaListada = await noArquivo();
      await sql.x(`UPDATE article_translations SET review_status = 'published' WHERE slug = 'materia-1'`);
      record(
        "sitemap: materia RETIRADA some do arquivo na leitura seguinte, com a contagem guardada",
        listada && !aindaListada,
        `antes=${listada ? "presente" : "AUSENTE"} depois=${aindaListada ? "PRESENTE" : "ausente"}`,
      );
    }

    // ------------------------------------------------------------------ (4)
    // NAO-VAZAMENTO: a pagina publica guardavel nao pode carregar dado pessoal.
    // Sem sessao nao ha o que vazar — a prova aqui e que a ficha (a unica rota
    // publica com cache de ROTA) responde IGUAL com e sem cookie de sessao.
    const comCookie = await fetch(`${base}/pt/filmes/${SLUG}/`, {
      headers: { cookie: "cinerie_session=alguem; outro=1" },
    });
    const semCookie = await fetch(`${base}/pt/filmes/${SLUG}/`);
    const iguais = (await comCookie.text()) === (await semCookie.text());
    record(
      "ficha guardavel responde IDENTICO com e sem cookie (nada pessoal no HTML)",
      iguais,
      iguais ? "bytes identicos" : "o HTML mudou com o cookie — NAO pode ser cacheado",
    );

    // ------------------------------------------------------------------ (5)
    // O `?ranking=` nao pode mais mudar O QUE A PAGINA RENDERIZA.
    //
    // A PRIMEIRA VERSAO DESTA PROVA COMPARAVA BYTES, E ESTAVA ERRADA. Ela
    // reprovava, e o diagnostico (que este script imprime) mostrou onde: a
    // divergencia era a NUMERACAO DE CHUNK do payload RSC (`c:I[9620...` vs
    // `d:I[9620...`), nao conteudo. Numa rota dinamica o Next embute o estado do
    // roteador — inclusive a query — no payload de Flight; identidade de bytes
    // e inalcancavel por construcao, e exigi-la seria medir o framework em vez
    // do produto.
    //
    // O que importa e a ABA ATIVA: se o servidor ainda lesse `?ranking=`, o
    // `aria-selected="true"` mudaria de botao — e um HTML guardado entregaria a
    // aba de um leitor para outro. E isso que se mede.
    const abaAtiva = (html: string): string | null =>
      /<button[^>]*aria-selected="true"[^>]*id="([^"]+)"/.exec(html)?.[1] ??
      /<button[^>]*id="([^"]+)"[^>]*aria-selected="true"/.exec(html)?.[1] ??
      null;

    const semQuery = await (await fetch(`${base}/pt/filmes/`)).text();
    // CONTROLE: a aba precisa ser LEGIVEL no HTML. Se o seletor nao achasse
    // nada, `null === null` passaria e a prova nao teria medido coisa alguma.
    const abaSem = abaAtiva(semQuery);
    record(
      "CONTROLE: a aba ativa e legivel no HTML do servidor",
      abaSem !== null,
      abaSem ?? "nenhum botao com aria-selected=true — a prova seguinte nao mede nada",
    );
    if (abaSem !== null) {
      const comQuery = await (await fetch(`${base}/pt/filmes/?ranking=classicos`)).text();
      const abaCom = abaAtiva(comQuery);
      record(
        "`?ranking=` NAO altera a aba ativa do servidor (a aba virou controle de cliente)",
        abaCom === abaSem,
        `sem query: ${abaSem} | com ?ranking=classicos: ${abaCom ?? "(nenhuma)"}`,
      );
    }

    // ------------------------------------------------------------------ (6)
    // TODA FICHA RENDERIZA — a prova que faltava.
    //
    // POR QUE ESTE BLOCO EXISTE. Em 2026-08-28 TODA `/pt/series/{slug}/`
    // respondia 500 em producao. Este mesmo script ja subia Next real e
    // PostgreSQL real, ja semeava 3.000 series — e passava 14/14, porque
    // NUNCA PEDIA UMA SERIE. As provas 6 e 7 pediam `/pt/filmes/filme-1/` e
    // concluiam sobre "a ficha" a partir de uma unica das dez.
    //
    // A causa era `generateStaticParams` (que a #245 deu as 10 fichas) na
    // UNICA ficha que tambem le `searchParams`: o Next classifica a rota como
    // SSG no build, tenta gerar o HTML estatico na primeira visita, esbarra na
    // query e devolve 500 (`DYNAMIC_SERVER_USAGE` / "Page changed from static
    // to dynamic at runtime"). Nada disso aparece em `typecheck`, `lint`,
    // `build` ou em teste que importe o modulo da rota: so aparece quando
    // ALGUEM PEDE A URL do servidor Next de producao.
    //
    // Por isso a prova aqui e por REQUISICAO e olha o CORPO. Status 200 sozinho
    // nao basta: o teto e a pagina ter renderizado o titulo daquela entidade.
    const fichas: ReadonlyArray<readonly [string, string, string]> = [
      ["/pt/filmes/filme-1/", "Titulo filme 1", "ficha de filme"],
      ["/pt/series/serie-1/", "Titulo serie 1", "ficha de serie"],
      // A FORMA EXATA QUE QUEBROU: ficha de serie COM a query que o
      // `?temporada=` produz. Se alguem readicionar `generateStaticParams`
      // aqui, esta linha fica vermelha.
      [
        "/pt/series/serie-1/?temporada=1",
        "Titulo serie 1",
        "ficha de serie COM ?temporada= (a forma que caiu em producao)",
      ],
      ["/pt/pessoas/pessoa-1/", "Titulo pessoa 1", "ficha de pessoa"],
    ];
    for (const [route, marcador, label] of fichas) {
      const res = await fetch(`${base}${route}`);
      const html = await res.text();
      // A pagina de erro do Next responde 500 com este texto; se o corpo
      // trouxer isso, "renderizou" e mentira mesmo com outro status.
      const paginaDeErro = html.includes("server-side exception");
      const ok = res.status === 200 && html.includes(marcador) && !paginaDeErro;
      record(
        `${label} RENDERIZA (requisicao real ao Next, corpo conferido)`,
        ok,
        `status=${res.status} ` +
          `titulo "${marcador}" ${html.includes(marcador) ? "presente" : "AUSENTE"}` +
          (paginaDeErro ? " | corpo e a pagina de erro do Next" : ""),
      );
    }

    // CONTROLE do bloco acima: o marcador precisa ser capaz de FALTAR. Se
    // `includes` casasse com qualquer coisa, as quatro provas passariam sem
    // medir nada. Uma ficha que nao existe tem que reprovar o mesmo criterio.
    const inexistente = await fetch(`${base}/pt/series/serie-nao-semeada-999999/`);
    const htmlInexistente = await inexistente.text();
    record(
      "CONTROLE: o criterio acima REPROVA uma ficha inexistente (404, sem titulo)",
      !(inexistente.status === 200 && htmlInexistente.includes("Titulo serie 1")),
      `status=${inexistente.status} — se isto passasse como 200+titulo, as 4 provas acima nao mediriam nada`,
    );

    // ------------------------------------------------------------------ (6b)
    // GUIA DE TEMPORADAS: o TEXTO no HTML; no payload, os DADOS — e nao a arvore.
    //
    // Medido em producao em 15/09/2026: cada episodio do guia ia DUAS vezes para o
    // documento — no HTML (887 bytes) e no payload RSC como arvore de elementos
    // (1.345 bytes). A lista virou client component (`EpisodeList`): o HTML fica
    // igual e o payload leva so os dados de cada episodio. A prova olha os DOIS
    // lados do MESMO documento servido pelo Next real.
    const htmlGuia = await (await fetch(`${base}/pt/series/${SERIES_SLUG}/`)).text();
    const payloadGuia = decodeFlight(htmlGuia);
    const linhasNoHtml = (htmlGuia.match(/<article class="episode-row">/g) ?? []).length;
    const semTexto = Array.from({ length: GUIDE_EPISODE_COUNT }, (_, i) => i + 1).filter(
      (n) =>
        !htmlGuia.includes(`>${guideEpisodeTitle(n)}<`) ||
        !htmlGuia.includes(`>${guideEpisodeOverview(n)}<`),
    );
    record(
      "guia de temporadas: TODO episodio da temporada sai no HTML, com titulo e sinopse inteira",
      linhasNoHtml === GUIDE_EPISODE_COUNT && semTexto.length === 0,
      `linhas=${linhasNoHtml}/${GUIDE_EPISODE_COUNT} sem-texto=[${semTexto.join(",")}]`,
    );
    // CONTROLE: o payload foi decodificado e traz a ficha e o guia. Sem isto, a
    // prova seguinte ("nao ha arvore") passaria com um payload vazio.
    record(
      "CONTROLE: o payload RSC da ficha de serie foi lido (titulo da serie e dados do guia presentes)",
      payloadGuia.includes("Titulo serie 1") &&
        payloadGuia.includes(guideEpisodeOverview(GUIDE_EPISODE_COUNT)),
      `payload decodificado=${payloadGuia.length} caracteres`,
    );
    const linhasComoArvore = (payloadGuia.match(/"className":"episode-row"/g) ?? []).length;
    record(
      "guia de temporadas: o payload RSC leva os DADOS de cada episodio, e nao a arvore de elementos de cada linha",
      linhasComoArvore === 0,
      `linhas como arvore no payload=${linhasComoArvore} (a lista renderizada no servidor punha uma por episodio)`,
    );

    // ------------------------------------------------------------------ (7)
    // "MAIS COMO ESTE": A VERTICAL DO CARD SAI NO HTML.
    //
    // MEDIDO em producao (2026-08-28): na ficha de serie os 8 cards saiam com
    // `data-entity-type="movie"`, rotulo "Filme" e `href` para `/pt/filmes/` —
    // e os alvos eram series. 32.889 paginas indexaveis publicando link morto.
    //
    // A prova le os `href` que REALMENTE sairam no HTML do servidor. Nao ha
    // como faze-la sem pedir a URL: o defeito vivia no componente e no
    // presenter, e o teste puro que existia (`similar-titles-presenter.test.ts`)
    // ate afirmava sobre `href` — so que apenas no caso FILME, travando o
    // segmento cravado como se fosse a especificacao.
    const cardsDe = (html: string): readonly string[] =>
      [...html.matchAll(/<a[^>]*class="similar-card"[^>]*href="([^"]+)"/g)].map((m) => m[1]);

    const htmlSerie = await (await fetch(`${base}/pt/series/${SERIES_SLUG}/`)).text();
    const cardsSerie = cardsDe(htmlSerie);

    // CONTROLE PRIMEIRO: sem cards, tudo abaixo passaria por vacuidade
    // (`[].every(...)` e `true`). Esta e a prova que impede isso.
    record(
      "CONTROLE: a ficha de serie REALMENTE publica cards de 'Mais como este'",
      cardsSerie.length > 0,
      `${cardsSerie.length} card(s) — se fosse 0, as provas seguintes passariam sem medir nada`,
    );

    if (cardsSerie.length > 0) {
      const paraFilmes = cardsSerie.filter((href) => href.startsWith("/pt/filmes/"));
      record(
        "card de SERIE aponta para /pt/series/ (nenhum card da ficha de serie vai para /pt/filmes/)",
        paraFilmes.length === 0,
        paraFilmes.length === 0
          ? `${cardsSerie.length} card(s), todos em /pt/series/`
          : `${paraFilmes.length} de ${cardsSerie.length} apontam para /pt/filmes/: ${paraFilmes.join(" ")}`,
      );

      // Todo destino tem de EXISTIR. E o dano que o usuario sente.
      const status = await Promise.all(
        cardsSerie.map(async (href) => [href, (await fetch(`${base}${href}`)).status] as const),
      );
      const mortos = status.filter(([, code]) => code !== 200);
      record(
        "todo destino de card da ficha de serie responde 200 (zero link morto publicado)",
        mortos.length === 0,
        mortos.length === 0
          ? `${status.length} destino(s) conferido(s), todos 200`
          : `${mortos.length} morto(s): ${mortos.map(([h, c]) => `${h}=${c}`).join(" ")}`,
      );

      record(
        "o card de serie e rotulado 'Série', nao 'Filme' (label + atributo, invariante 11)",
        htmlSerie.includes('data-entity-type="tv"') &&
          /<span class="similar-card__type">Série<\/span>/.test(htmlSerie),
        `data-entity-type="tv" ${htmlSerie.includes('data-entity-type="tv"') ? "presente" : "AUSENTE"}; ` +
          `rotulo Série ${/similar-card__type">Série</.test(htmlSerie) ? "presente" : "AUSENTE"}`,
      );

      // A COLISAO. O card da serie homonima tem de ir para `/pt/series/`, E o
      // `/pt/filmes/` do MESMO slug tem de existir — senao a prova nao mediu a
      // colisao, mediu um 404 comum.
      const colisaoFilme = await fetch(`${base}/pt/filmes/${COLLISION_SLUG}/`);
      record(
        `CONTROLE da colisao: /pt/filmes/${COLLISION_SLUG}/ existe e e OUTRA obra`,
        colisaoFilme.status === 200,
        `status=${colisaoFilme.status} — se fosse 404, a prova seguinte viraria um teste de link morto comum`,
      );
      record(
        "colisao de slug: o card da SERIE homonima vai para /pt/series/, nao para o filme de mesmo slug",
        cardsSerie.includes(`/pt/series/${COLLISION_SLUG}/`) &&
          !cardsSerie.includes(`/pt/filmes/${COLLISION_SLUG}/`),
        `cards com "${COLLISION_SLUG}": ${cardsSerie.filter((h) => h.includes(COLLISION_SLUG)).join(" ") || "(nenhum)"}`,
      );
    }

    // A ficha de FILME nao pode ter regredido: o bloco dela continua em filme.
    const htmlFilme = await (await fetch(`${base}/pt/filmes/${SLUG}/`)).text();
    const cardsFilme = cardsDe(htmlFilme);
    record(
      "a ficha de FILME segue apontando para /pt/filmes/ (a correcao nao inverteu a vertical)",
      cardsFilme.every((href) => href.startsWith("/pt/filmes/")),
      cardsFilme.length === 0
        ? "sem bloco nesta ficha — nada a inverter"
        : `${cardsFilme.length} card(s): ${[...new Set(cardsFilme.map((h) => h.split("/")[2]))].join(",")}`,
    );

    // O rotulo da relacao tem de dizer a relacao REAL. Em producao a serie
    // exibia "Mesma coleção" sobre "Recomendados pelo TMDB" — o kicker estava
    // cravado no componente e so o nome variava.
    const kickerSerie = /similar-titles__relation-kicker">([^<]*)</.exec(htmlSerie)?.[1] ?? null;
    record(
      "o kicker da serie NAO diz 'Mesma coleção' quando o dataset e recomendacao",
      kickerSerie !== null && kickerSerie !== "Mesma coleção",
      `kicker exibido: ${kickerSerie === null ? "(nao encontrado)" : `"${kickerSerie}"`}`,
    );

    // ---------------------------------------------------------------- LABORATORIO
    // `CINERIE_LAB_HOLD_SECONDS`: mantem o Next e o banco semeado de pe DEPOIS das
    // provas, para medicao por fora — `seo:audit` e `perf:lab`. Nao muda prova
    // nenhuma, e sem a variavel o validador termina como sempre terminou.
    //
    // `CINERIE_LAB_STOP_FILE`: o hold termina ANTES do prazo quando esse arquivo
    // aparece, e o `finally` abaixo derruba o Next e o Postgres. Matar o processo no
    // lugar disso pula o `finally` — medido: `next start` e `postgres.exe` ficaram
    // orfaos, segurando as portas e o diretorio de dados.
    const holdSeconds = Number(process.env.CINERIE_LAB_HOLD_SECONDS ?? "0");
    if (Number.isFinite(holdSeconds) && holdSeconds > 0) {
      const stopFile = process.env.CINERIE_LAB_STOP_FILE ?? "";
      console.log(
        `\n[lab] Next de pe em ${base} por ${holdSeconds}s (CINERIE_LAB_HOLD_SECONDS)` +
          (stopFile === "" ? "" : ` ou ate existir ${stopFile} (CINERIE_LAB_STOP_FILE)`),
      );
      const deadline = Date.now() + holdSeconds * 1000;
      while (Date.now() < deadline && !(stopFile !== "" && existsSync(stopFile))) {
        await new Promise((resolve) => setTimeout(resolve, Math.min(2000, Math.max(0, deadline - Date.now()))));
      }
    }
  } finally {
    for (const child of servers) child.kill();
    if (disconnect) await disconnect().catch(() => undefined);
    if (started) await pg.stop().catch(() => undefined);
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n=== ${results.length - failed.length}/${results.length} PASS ===`);
  if (failed.length > 0) {
    for (const f of failed) console.log(`  FAIL ${f.n}. ${f.name} — ${f.detail}`);
    process.exitCode = 1;
  }
}

/**
 * `process.exit(1)` EXPLICITO, e nao so `process.exitCode`.
 *
 * Este repositorio ja registrou um validador que MORRIA e era reportado como
 * PASS: com processos filhos vivos (aqui: o `next start` e o Postgres
 * embarcado) o `exitCode` pode nao ser o codigo com que o processo termina.
 * Um validador que falha em silencio e pior que nenhum validador.
 */
main()
  .then(() => {
    if (process.exitCode !== undefined && process.exitCode !== 0) process.exit(1);
    process.exit(0);
  })
  .catch((error: unknown) => {
    console.error("[FAIL] validador ABORTOU antes de terminar as provas:");
    console.error(error);
    process.exit(1);
  });
