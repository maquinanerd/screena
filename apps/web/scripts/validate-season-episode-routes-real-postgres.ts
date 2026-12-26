/**
 * validate-season-episode-routes-real-postgres.ts — Validacao DESCARTAVEL da
 * FASE 4 (rotas publicas de temporada e episodio) contra PostgreSQL 16 REAL
 * efemero.
 *
 * FERRAMENTA DE DESENVOLVIMENTO DESCARTAVEL. Nao roda no render/build/producao.
 * Prova, ponta a ponta e com banco real, os seams das novas rotas chamando
 * DIRETAMENTE as MESMAS camadas server-only que o app usa (sem subir Next):
 * getSeasonPageData / getEpisodePageData e o sitemap paginado.
 *
 * Cobre: temporada valida/invalida/de outra serie, episodios ordenados,
 * anterior/proximo, primeiro/ultimo, data/duracao, midia ausente, decisao
 * persistida index/noindex, canonical; o PORTAO DE CONTEUDO que tirou os dois
 * tipos da valvula de 2026-08-27 (22/09/2026): sinopse propria ou guia de 3
 * episodios na temporada, sinopse e imagem no episodio, heranca da serie fora do
 * indice (D3 e decisao); sitemap paginado NO BANCO dos dois tipos (shards com
 * LIMIT=2, contagem == pagina, pagina e sitemap concordando item a item, 404
 * estrito, prova instrumentada de LIMIT); a PROCURA da serie dona nos dois lados
 * de cada corte, com a chave de emergencia, e a simulacao SQL contra o sitemap; e
 * JSON-LD HTML-safe.
 *
 * Motor: `embedded-postgres` (PostgreSQL 16 real, EFEMERO). Zero rede/Gemini/TMDB.
 * Uso: pnpm --filter @screena/web validate:season-episode-routes
 */

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import EmbeddedPostgres from "embedded-postgres";
import { EPISODE_GATE_ENV_VAR, EPISODE_GATE_MIN_SERIES_VOTES } from "@screena/config";
import { runChild } from "@screena/db/async-child-process";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "..", "..", "..");
const dbDir = path.join(repoRoot, "packages", "db");
const dbSchema = path.join(dbDir, "prisma", "schema.prisma");
const dbRequire = createRequire(path.join(dbDir, "package.json"));

const LANGUAGE = "pt-BR";
const SITE = "https://cinerie.com";
const LIMIT = 2;

interface CheckResult {
  readonly n: number;
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}
const results: CheckResult[] = [];
function record(n: number, name: string, ok: boolean, detail: string): void {
  results.push({ n, name, ok, detail });
  console.log(`[${ok ? "PASS" : "FAIL"}] ${n}. ${name} — ${detail}`);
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

function locsInXml(xml: string): string[] {
  const out: string[] = [];
  const re = /<loc>([^<]*)<\/loc>/g;
  let m = re.exec(xml);
  while (m !== null) {
    if (m[1] !== undefined) out.push(m[1]);
    m = re.exec(xml);
  }
  return out;
}

type PrismaLike = {
  tvShow: { create: (args: unknown) => Promise<{ id: bigint }> };
  tvShowOriginCountry: { create: (args: unknown) => Promise<unknown> };
  $executeRawUnsafe: (sql: string) => Promise<number>;
  $queryRawUnsafe: <T>(sql: string) => Promise<T>;
  $transaction: <T>(fn: (tx: PrismaLike) => Promise<T>) => Promise<T>;
  slug: { create: (args: unknown) => Promise<unknown> };
  entityTranslation: { create: (args: unknown) => Promise<unknown> };
  season: { create: (args: unknown) => Promise<{ id: bigint }> };
  episode: { create: (args: unknown) => Promise<{ id: bigint }> };
  pageIndexabilityDecision: { create: (args: unknown) => Promise<unknown> };
  tmdbVideo: { create: (args: unknown) => Promise<unknown> };
};

/**
 * Sinopse que chega ao piso do portao (`MIN_SYNOPSIS_CHARS` = 60) e uma que nao
 * chega. As duas sao LITERAIS de proposito: derivar do piso faria o fixture
 * acompanhar um piso errado.
 */
const SINOPSE_LONGA =
  "Uma familia descobre, na mesma noite, o segredo que o pai guardou por vinte anos.";
const SINOPSE_CURTA = "Episodio de estreia.";

async function seedSeries(
  prisma: PrismaLike,
  opts: {
    tmdbId: number;
    slug: string;
    title: string;
    posterPath?: string | null;
    /** Titulo da linha pt-BR; ausente = o proprio `title`. */
    translationTitle?: string;
    /** Votos no TMDB; ausente = 100 mil, bem acima de qualquer corte. */
    votes?: number;
    /** Paises de origem, na ordem gravada; ausente = nenhum. */
    countries?: readonly string[];
  },
): Promise<bigint> {
  // 100 mil votos: a serie da fixture passa com folga no portao de relevancia de
  // 24/09/2026 e no de procura dos episodios. A maior parte dos casos testa conteudo
  // e heranca; a procura tem bloco proprio no fim, com votos explicitos.
  const tv = await prisma.tvShow.create({
    data: {
      tmdbId: opts.tmdbId,
      nameOriginal: opts.title,
      posterPath: opts.posterPath ?? null,
      voteCountTmdb: opts.votes ?? 100_000,
    },
    select: { id: true },
  });
  for (const [position, countryCode] of (opts.countries ?? []).entries()) {
    await prisma.tvShowOriginCountry.create({ data: { tvShowId: tv.id, countryCode, position } });
  }
  await prisma.slug.create({
    data: { entityType: "tv", entityId: tv.id, languageCode: LANGUAGE, slug: opts.slug, isCanonical: true },
  });
  await prisma.entityTranslation.create({
    data: { entityType: "tv", entityId: tv.id, languageCode: LANGUAGE, title: opts.translationTitle ?? opts.title },
  });
  return tv.id;
}

async function seedSeason(
  prisma: PrismaLike,
  opts: {
    tvShowId: bigint;
    seasonNumber: number;
    name?: string | null;
    episodeCount?: number | null;
    overview?: string | null;
  },
): Promise<bigint> {
  const season = await prisma.season.create({
    data: {
      tvShowId: opts.tvShowId,
      seasonNumber: opts.seasonNumber,
      name: opts.name ?? null,
      overview: opts.overview ?? null,
      airDate: new Date(`20${10 + opts.seasonNumber}-01-01`),
      episodeCount: opts.episodeCount ?? null,
      posterPath: null,
    },
    select: { id: true },
  });
  return season.id;
}

async function seedEpisode(
  prisma: PrismaLike,
  opts: {
    seasonId: bigint;
    tvShowId: bigint;
    episodeNumber: number;
    still?: string | null;
    overview?: string | null;
    /** `episodes.tmdb_id`: sem ele nao ha chave de midia (imagem, trailer). */
    tmdbId?: number | null;
  },
): Promise<bigint> {
  const episode = await prisma.episode.create({
    data: {
      tmdbId: opts.tmdbId ?? null,
      seasonId: opts.seasonId,
      tvShowId: opts.tvShowId,
      episodeNumber: opts.episodeNumber,
      name: `Episodio ${opts.episodeNumber}`,
      overview: opts.overview === undefined ? SINOPSE_LONGA : opts.overview,
      airDate: new Date("2020-02-10"),
      runtimeMinutes: 48,
      stillPath: opts.still === undefined ? "/media/still.jpg" : opts.still,
    },
    select: { id: true },
  });
  return episode.id;
}

async function seedNoindex(
  prisma: PrismaLike,
  entityType: "tv" | "season" | "episode",
  entityId: bigint,
): Promise<void> {
  await prisma.pageIndexabilityDecision.create({
    data: {
      entityType,
      entityId,
      languageCode: LANGUAGE,
      url: `${SITE}/pt/series/x/`,
      decision: "noindex",
      isCurrent: true,
      decisionOrigin: "human_override",
      reason: "teste noindex",
    },
  });
}

interface SeoView {
  decision: string;
  reason: string;
  decisionSource: string;
  robots: { index: boolean; follow: boolean };
  includeInSitemap: boolean;
}

interface Seams {
  getSeasonPageData: (slug: string, season: number) => Promise<{
    view: {
      seasonNumber: number;
      poster: { src: string } | null;
      episodes: { episodeNumber: number; href: string }[];
      prevSeason: { seasonNumber: number } | null;
      nextSeason: { seasonNumber: number } | null;
    };
    seo: SeoView;
    canonicalUrl: string;
  } | null>;
  getEpisodePageData: (slug: string, season: number, episode: number) => Promise<{
    view: {
      episodeNumber: number;
      seasonNumber: number;
      dateLabel: string | null;
      runtimeLabel: string | null;
      still: { src: string } | null;
      prevEpisode: { episodeNumber: number } | null;
      nextEpisode: { episodeNumber: number } | null;
    };
    trailer: { embedUrl: string } | null;
    seo: SeoView;
    canonicalUrl: string;
  } | null>;
  getSitemapIndexXml: (opts?: { limit?: number }) => Promise<{ xml: string; contentType: string }>;
  getSitemapShardXml: (
    id: string,
    opts?: { limit?: number },
    client?: unknown,
  ) => Promise<{ xml: string; contentType: string } | null>;
  serializeJsonLd: (value: unknown) => string;
}

/** As URLs de TODOS os shards anunciados de um tipo, lidas shard a shard. */
async function urlsDoTipo(
  seams: Seams,
  anunciados: readonly string[],
  tipo: "seasons" | "episodes",
): Promise<{ shards: number; urls: string[] }> {
  const ids = anunciados
    .map((u) => u.split("/").pop() ?? "")
    .filter((id) => new RegExp(`^sitemap-pt-BR-${tipo}-\\d+\\.xml$`).test(id));
  const urls: string[] = [];
  for (const id of ids) {
    const shard = await seams.getSitemapShardXml(id, { limit: LIMIT });
    if (shard !== null) urls.push(...locsInXml(shard.xml));
  }
  return { shards: ids.length, urls };
}

/** O arquivo SQL como roda em producao: numa transacao READ ONLY, devolvendo uma linha. */
async function runReadOnlySqlFile(prisma: PrismaLike, file: string): Promise<Record<string, unknown>> {
  const statements = readFileSync(file, "utf8")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .split(/;\s*(?:\n|$)/)
    .map((stmt) => stmt.trim())
    .filter((stmt) => stmt !== "");
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    let rows: Record<string, unknown>[] = [];
    for (const stmt of statements) {
      if (/^SET\s/i.test(stmt)) await tx.$executeRawUnsafe(stmt);
      else rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(stmt);
    }
    // O SET do arquivo e de SESSAO; nao pode vazar para o resto do validador.
    for (const nome of ["default_transaction_read_only", "statement_timeout", "lock_timeout"]) {
      await tx.$executeRawUnsafe(`RESET ${nome}`);
    }
    return rows[0] ?? {};
  });
}

/**
 * A PROCURA da serie dona (`episode-gate.ts`): os dois lados de cada corte, na
 * pagina e no SQL do sitemap, com a chave de emergencia ligada e desligada. Todas
 * as series daqui estao no indice por outro motivo (pais EUA/BR), entao so a
 * procura decide.
 */
async function runDemandChecks(prisma: PrismaLike, seams: Seams): Promise<void> {
  const corte = EPISODE_GATE_MIN_SERIES_VOTES;
  const series = [
    { slug: "eua-no-corte", votes: corte, countries: ["US"], indexa: true },
    { slug: "eua-abaixo", votes: corte - 1, countries: ["US"], indexa: false },
    { slug: "eua-sem-voto", votes: 0, countries: ["US"], indexa: false },
    { slug: "brasileira-sem-voto", votes: 0, countries: ["BR"], indexa: true },
    // O Brasil vale em QUALQUER posicao da lista de paises.
    { slug: "coproducao-brasileira", votes: 1, countries: ["US", "BR"], indexa: true },
  ];
  for (const [i, serie] of series.entries()) {
    const id = await seedSeries(prisma, { tmdbId: 97500000 + i, title: serie.slug, ...serie });
    const seasonId = await seedSeason(prisma, { tvShowId: id, seasonNumber: 1, overview: SINOPSE_LONGA });
    await seedEpisode(prisma, { seasonId, tvShowId: id, episodeNumber: 1 });
  }

  const foto = async () => {
    // LIMIT folgado: um arquivo so por tipo, sem depender dos cortes de pagina.
    const xml = async (tipo: string) =>
      new Set(locsInXml((await seams.getSitemapShardXml(`sitemap-pt-BR-${tipo}-1.xml`, { limit: 1000 }))?.xml ?? ""));
    const [eps, temporadas] = [await xml("episodes"), await xml("seasons")];
    // O INDEX, com arquivos de 2 enderecos: a CONTAGEM tem de aplicar a mesma regra
    // que a pagina do arquivo, senao ele anuncia arquivos a mais ou a menos.
    const index = await seams.getSitemapIndexXml({ limit: 2 });
    const arquivos = locsInXml(index.xml).filter((loc) => loc.includes("-episodes-")).length;
    const linhas = [];
    for (const { slug, indexa } of series) {
      const pagina = await seams.getEpisodePageData(slug, 1, 1);
      const temporada = await seams.getSeasonPageData(slug, 1);
      linhas.push({
        slug,
        indexa,
        pagina: pagina?.seo.robots.index ?? null,
        follow: pagina?.seo.robots.follow ?? null,
        motivo: pagina?.seo.reason ?? "",
        mapa: eps.has(`${SITE}/pt/series/${slug}/temporadas/1/episodios/1/`),
        temporada:
          temporada?.seo.robots.index === true && temporadas.has(`${SITE}/pt/series/${slug}/temporadas/1/`),
      });
    }
    return { linhas, total: eps.size, arquivos };
  };
  const resumo = (linhas: { slug: string; pagina: boolean | null; mapa: boolean }[]) =>
    linhas.map((l) => `${l.slug}=${l.pagina}/${l.mapa}`).join(" ");

  delete process.env[EPISODE_GATE_ENV_VAR];
  const ligado = await foto();
  record(
    35,
    `PROCURA: episodio so indexa com ${corte} votos na serie, ou se ela e brasileira; pagina e sitemap concordam`,
    ligado.linhas.every((l) => l.pagina === l.indexa && l.mapa === l.indexa),
    resumo(ligado.linhas),
  );
  record(
    36,
    "PROCURA: quem sai fica noindex com FOLLOW e com o motivo da procura",
    ligado.linhas.filter((l) => !l.indexa).every((l) => l.follow === true && l.motivo.includes("votos no TMDB")),
    ligado.linhas.find((l) => !l.indexa)?.motivo ?? "",
  );
  record(
    37,
    "PROCURA nao toca na TEMPORADA: as 5 seguem na pagina e no sitemap",
    ligado.linhas.every((l) => l.temporada),
    ligado.linhas.map((l) => `${l.slug}=${l.temporada}`).join(" "),
  );

  process.env[EPISODE_GATE_ENV_VAR] = "off";
  const desligado = await foto();
  delete process.env[EPISODE_GATE_ENV_VAR];
  record(
    38,
    "CINERIE_EPISODE_GATE=off: os 5 episodios voltam, na pagina e no sitemap",
    desligado.linhas.every((l) => l.pagina === true && l.mapa) && desligado.total === ligado.total + 2,
    `${resumo(desligado.linhas)} total=${ligado.total}->${desligado.total}`,
  );

  record(
    39,
    "PROCURA na CONTAGEM: o index anuncia exatamente os arquivos que cabem, ligado e desligado",
    ligado.arquivos === Math.ceil(ligado.total / 2) &&
      desligado.arquivos === Math.ceil(desligado.total / 2) &&
      desligado.arquivos > ligado.arquivos,
    `ligado=${ligado.total} em ${ligado.arquivos} desligado=${desligado.total} em ${desligado.arquivos}`,
  );

  // A SIMULACAO que o dono le antes de decidir. Se ela divergir do sitemap, os
  // numeros da decisao estao errados.
  const linha = await runReadOnlySqlFile(
    prisma,
    path.join(repoRoot, "docs", "operations", "simulacao-episodios-no-indice.sql"),
  );
  const sim = linha.simulacao as
    | { sem_procura: { episodios: number }; com_procura: { episodios: number }; corte: number[][] }
    | undefined;
  // Colunas do corte: votos_min, episodios, series, episodios_br, series_br, exibidos_365d.
  const zero = sim?.corte.find(([votos]) => votos === 0);
  record(
    40,
    "SIMULACAO: sem e com a procura batem com o sitemap, e as brasileiras estao contadas",
    Number(sim?.sem_procura.episodios) === desligado.total &&
      Number(sim?.com_procura.episodios) === ligado.total &&
      Number(zero?.[1]) === desligado.total &&
      Number(zero?.[3]) === 2 &&
      Number(zero?.[4]) === 2,
    `sem=${sim?.sem_procura.episodios}/${desligado.total} com=${sim?.com_procura.episodios}/${ligado.total} brasileiros=${zero?.[3]}`,
  );

  // O PAINEL (apps/admin, Cobertura) conta com um SQL proprio, sem o portao de
  // localizacao da serie. Por isso o que se compara e a DIFERENCA que a regra faz.
  const { coverageSql } = await import("../../../services/sync/src/scheduler/runtime/coverage");
  const doPainel = async () => {
    const [row] = await prisma.$queryRawUnsafe<{ indexable: number }[]>(coverageSql("episode"));
    return Number(row?.indexable);
  };
  const painelLigado = await doPainel();
  process.env[EPISODE_GATE_ENV_VAR] = "off";
  const painelDesligado = await doPainel();
  delete process.env[EPISODE_GATE_ENV_VAR];
  record(
    41,
    "PAINEL: a regra tira da Cobertura os mesmos episodios que tira do sitemap",
    painelDesligado - painelLigado === desligado.total - ligado.total && painelLigado > 0,
    `painel=${painelDesligado}->${painelLigado} sitemap=${desligado.total}->${ligado.total}`,
  );
}

async function runChecks(prisma: PrismaLike, seams: Seams): Promise<void> {
  // ---- Seed ---------------------------------------------------------------
  //
  // O portao de CONTEUDO (saida da valvula de 2026-08-27, 22/09/2026):
  //   temporada: serie no indice + (sinopse propria OU 3 episodios com sinopse)
  //   episodio:  serie no indice + sinopse de verdade + imagem propria
  // Cada linha abaixo isola uma parte da regra.
  const idA = await seedSeries(prisma, { tmdbId: 97000001, slug: "serie-a", title: "Serie A", posterPath: "/media/serie-a.webp" });
  const idB = await seedSeries(prisma, { tmdbId: 97000002, slug: "serie-b", title: "Serie B" });
  // C: slug de fallback e titulo pt-BR COPIADO do original — o portao D3 tira a
  // serie do indice, e ela leva temporada e episodio junto.
  const idC = await seedSeries(prisma, { tmdbId: 97000003, slug: "tmdb-97000003", title: "길" });
  // D: decisao persistida noindex na SERIE.
  const idD = await seedSeries(prisma, { tmdbId: 97000004, slug: "serie-d", title: "Serie D" });
  await seedNoindex(prisma, "tv", idD);

  const a1 = await seedSeason(prisma, { tvShowId: idA, seasonNumber: 1, episodeCount: 4, overview: SINOPSE_LONGA });
  const a2 = await seedSeason(prisma, { tvShowId: idA, seasonNumber: 2, episodeCount: 3 });
  const a3 = await seedSeason(prisma, { tvShowId: idA, seasonNumber: 3, episodeCount: 2 });
  const a4 = await seedSeason(prisma, { tvShowId: idA, seasonNumber: 4, episodeCount: 1, overview: SINOPSE_LONGA });
  const b1 = await seedSeason(prisma, { tvShowId: idB, seasonNumber: 1, episodeCount: 1, overview: SINOPSE_LONGA });
  const c1 = await seedSeason(prisma, { tvShowId: idC, seasonNumber: 1, episodeCount: 1, overview: SINOPSE_LONGA });
  const d1 = await seedSeason(prisma, { tvShowId: idD, seasonNumber: 1, episodeCount: 1, overview: SINOPSE_LONGA });

  // A1: sinopse propria. E1 completo; E2 sem imagem; E3 com sinopse curta; E4
  // completo, com decisao persistida noindex.
  await seedEpisode(prisma, { seasonId: a1, tvShowId: idA, episodeNumber: 1, tmdbId: 97100011 });
  await seedEpisode(prisma, { seasonId: a1, tvShowId: idA, episodeNumber: 2, still: null, tmdbId: 97100012 });
  await seedEpisode(prisma, { seasonId: a1, tvShowId: idA, episodeNumber: 3, overview: SINOPSE_CURTA });
  const a1e4 = await seedEpisode(prisma, { seasonId: a1, tvShowId: idA, episodeNumber: 4 });
  // A2: sem sinopse propria, com GUIA de 3 episodios com sinopse.
  for (const n of [1, 2, 3]) await seedEpisode(prisma, { seasonId: a2, tvShowId: idA, episodeNumber: n });
  // A3: sem sinopse propria e so 2 episodios com sinopse — abaixo do guia.
  for (const n of [1, 2]) await seedEpisode(prisma, { seasonId: a3, tvShowId: idA, episodeNumber: n });
  // A4: sinopse propria, mas decisao persistida noindex.
  await seedEpisode(prisma, { seasonId: a4, tvShowId: idA, episodeNumber: 1, overview: SINOPSE_CURTA });
  await seedEpisode(prisma, { seasonId: b1, tvShowId: idB, episodeNumber: 1, still: null });
  await seedEpisode(prisma, { seasonId: c1, tvShowId: idC, episodeNumber: 1 });
  await seedEpisode(prisma, { seasonId: d1, tvShowId: idD, episodeNumber: 1 });

  // Trailer de EPISODIO (22/09/2026). O 1x1 tem um `Trailer` liberado; o 1x2 so
  // tem um `Clip` liberado — o controle: clipe nunca vira "trailer".
  const video = (tmdbId: number, id: string, key: string, videoType: string) =>
    prisma.tmdbVideo.create({
      data: {
        entityType: "episode",
        tmdbId,
        tmdbVideoId: id,
        site: "YouTube",
        videoKey: key,
        name: `${videoType} do episodio`,
        videoType,
        official: true,
        languageCode: "pt-BR",
        payloadHash: `hash-${id}`,
        licenseStatus: "licensed",
        displayAllowed: true,
      },
    });
  await video(97100011, "ep-trailer-1", "dQw4w9WgXcQ", "Trailer");
  await video(97100012, "ep-clip-2", "oHg5SJYRHA0", "Clip");

  await seedNoindex(prisma, "season", a4);
  await seedNoindex(prisma, "episode", a1e4);

  // ---- Temporada ----------------------------------------------------------
  const seasonA1 = await seams.getSeasonPageData("serie-a", 1);
  record(3, "temporada com sinopse propria -> dados e index", seasonA1 !== null && seasonA1.seo.decision === "index" && seasonA1.view.seasonNumber === 1, `seo=${seasonA1?.seo.decision}`);
  record(4, "episodios ordenados com href correto", JSON.stringify(seasonA1?.view.episodes.map((e) => e.episodeNumber)) === "[1,2,3,4]" && seasonA1?.view.episodes[0]?.href === "/pt/series/serie-a/temporadas/1/episodios/1/", `eps=${seasonA1?.view.episodes.map((e) => e.episodeNumber).join(",")}`);
  record(5, "canonical da temporada correto", seasonA1?.canonicalUrl === `${SITE}/pt/series/serie-a/temporadas/1/`, `canonical=${seasonA1?.canonicalUrl}`);

  const seasonA2 = await seams.getSeasonPageData("serie-a", 2);
  record(6, "temporada 2 -> anterior=1, proxima=3", seasonA2?.view.prevSeason?.seasonNumber === 1 && seasonA2?.view.nextSeason?.seasonNumber === 3, `prev=${seasonA2?.view.prevSeason?.seasonNumber}, next=${seasonA2?.view.nextSeason?.seasonNumber}`);
  record(7, "temporada 1 nao tem anterior", seasonA1?.view.prevSeason === null, `prev=${seasonA1?.view.prevSeason}`);

  record(8, "temporada inexistente -> null (404)", (await seams.getSeasonPageData("serie-a", 99)) === null, "null");
  record(9, "numero de temporada invalido -> null", (await seams.getSeasonPageData("serie-a", 0)) === null, "null");

  const seasonB1 = await seams.getSeasonPageData("serie-b", 1);
  record(10, "temporada e escopada a serie certa (A1:4 eps, B1:1 ep)", seasonA1?.view.episodes.length === 4 && seasonB1?.view.episodes.length === 1, `A=${seasonA1?.view.episodes.length}, B=${seasonB1?.view.episodes.length}`);
  record(11, "temporada de outra serie (serie-b nao tem T2) -> null", (await seams.getSeasonPageData("serie-b", 2)) === null, "null");

  const seasonA4 = await seams.getSeasonPageData("serie-a", 4);
  record(12, "decisao persistida noindex chega a temporada (com o MOTIVO dela, nao o do portao)", seasonA4?.seo.decision === "noindex" && seasonA4?.seo.decisionSource === "persisted-decision", `seo=${seasonA4?.seo.decision}, fonte=${seasonA4?.seo.decisionSource}`);

  record(13, "poster: temporada sem poster cai para o poster da serie", seasonA1?.view.poster?.src === "/media/serie-a.webp", `poster=${seasonA1?.view.poster?.src}`);
  record(14, "midia ausente: serie sem imagem -> poster null", seasonB1?.view.poster === null, `poster=${seasonB1?.view.poster}`);

  // ---- Episodio -----------------------------------------------------------
  const epA1E2 = await seams.getEpisodePageData("serie-a", 1, 2);
  record(15, "episodio valido -> dados", epA1E2 !== null && epA1E2.view.episodeNumber === 2, `seo=${epA1E2?.seo.decision}`);
  record(16, "episodio 2 -> anterior=1, proximo=3", epA1E2?.view.prevEpisode?.episodeNumber === 1 && epA1E2?.view.nextEpisode?.episodeNumber === 3, `prev=${epA1E2?.view.prevEpisode?.episodeNumber}, next=${epA1E2?.view.nextEpisode?.episodeNumber}`);

  const epA1E1 = await seams.getEpisodePageData("serie-a", 1, 1);
  record(17, "primeiro episodio nao tem anterior; data/duracao presentes", epA1E1?.view.prevEpisode === null && epA1E1?.view.dateLabel !== null && epA1E1?.view.runtimeLabel === "48 min", `prev=${epA1E1?.view.prevEpisode}, date=${epA1E1?.view.dateLabel}, rt=${epA1E1?.view.runtimeLabel}`);
  record(18, "still presente quando existe; ausente vira null", epA1E1?.view.still?.src === "/media/still.jpg" && epA1E2?.view.still === null, `e1=${epA1E1?.view.still?.src}, e2=${epA1E2?.view.still}`);

  record(19, "episodio inexistente -> null (404)", (await seams.getEpisodePageData("serie-a", 1, 99)) === null, "null");
  record(20, "temporada invalida para episodio -> null", (await seams.getEpisodePageData("serie-a", 99, 1)) === null, "null");
  record(21, "episodio de outra temporada (S4 nao tem E3) -> null", (await seams.getEpisodePageData("serie-a", 4, 3)) === null, "null");

  const epA1E4 = await seams.getEpisodePageData("serie-a", 1, 4);
  record(22, "decisao persistida noindex chega ao episodio COMPLETO (motivo da decisao); ultimo nao tem proximo", epA1E4?.seo.decision === "noindex" && epA1E4?.seo.decisionSource === "persisted-decision" && epA1E4?.view.nextEpisode === null, `seo=${epA1E4?.seo.decision}, fonte=${epA1E4?.seo.decisionSource}, next=${epA1E4?.view.nextEpisode}`);
  record(23, "canonical do episodio correto", epA1E1?.canonicalUrl === `${SITE}/pt/series/serie-a/temporadas/1/episodios/1/`, `canonical=${epA1E1?.canonicalUrl}`);
  record(33, "episodio com `Trailer` proprio liberado -> trailer na pagina", epA1E1?.trailer?.embedUrl.endsWith("/embed/dQw4w9WgXcQ") === true, `trailer=${epA1E1?.trailer?.embedUrl ?? "null"}`);
  record(34, "CONTROLE: episodio so com `Clip` -> sem trailer (clipe nunca vira trailer)", epA1E2 !== null && epA1E2.trailer === null, `trailer=${epA1E2?.trailer?.embedUrl ?? "null"}`);

  // ---- Portao de CONTEUDO (a saida da valvula por dado) --------------------
  const seasonA3 = await seams.getSeasonPageData("serie-a", 3);
  record(
    24,
    "PORTAO temporada: sinopse propria (A1) e guia de 3 episodios (A2) indexam; so 2 (A3) nao, com FOLLOW",
    seasonA1?.seo.decision === "index" &&
      seasonA2?.seo.decision === "index" &&
      seasonA3?.seo.decision === "noindex" &&
      seasonA3?.seo.decisionSource === "quality-gate" &&
      seasonA3?.seo.robots.follow === true,
    `A1=${seasonA1?.seo.decision} A2=${seasonA2?.seo.decision} A3=${seasonA3?.seo.decision}/${seasonA3?.seo.decisionSource}`,
  );
  const epA1E3 = await seams.getEpisodePageData("serie-a", 1, 3);
  record(
    25,
    "PORTAO episodio: completo indexa; sem imagem (E2) e com sinopse curta (E3) nao",
    epA1E1?.seo.decision === "index" &&
      epA1E2?.seo.decision === "noindex" &&
      epA1E2?.seo.decisionSource === "quality-gate" &&
      epA1E3?.seo.decision === "noindex" &&
      epA1E3?.seo.decisionSource === "quality-gate",
    `E1=${epA1E1?.seo.decision} E2=${epA1E2?.seo.decision} E3=${epA1E3?.seo.decision}`,
  );
  const heranca = await Promise.all([
    seams.getSeasonPageData("tmdb-97000003", 1),
    seams.getEpisodePageData("tmdb-97000003", 1, 1),
    seams.getSeasonPageData("serie-d", 1),
    seams.getEpisodePageData("serie-d", 1, 1),
  ]);
  record(
    26,
    "HERANCA: serie fora do indice (D3 em C, decisao noindex em D) leva temporada e episodio COMPLETOS junto",
    heranca.every((pagina) => pagina !== null && pagina.seo.decision === "noindex" && pagina.seo.decisionSource === "quality-gate"),
    heranca.map((p) => `${p?.seo.decision}/${p?.seo.decisionSource}`).join(" "),
  );

  // ---- Sitemap: os dois tipos VOLTARAM, pelo mesmo portao ------------------
  const index = await seams.getSitemapIndexXml({ limit: LIMIT });
  const anunciados = locsInXml(index.xml);
  const temporadas = await urlsDoTipo(seams, anunciados, "seasons");
  const episodios = await urlsDoTipo(seams, anunciados, "episodes");
  const esperadasTemporadas = [
    `${SITE}/pt/series/serie-a/temporadas/1/`,
    `${SITE}/pt/series/serie-a/temporadas/2/`,
    `${SITE}/pt/series/serie-b/temporadas/1/`,
  ].sort();
  const esperadosEpisodios = [
    `${SITE}/pt/series/serie-a/temporadas/1/episodios/1/`,
    `${SITE}/pt/series/serie-a/temporadas/2/episodios/1/`,
    `${SITE}/pt/series/serie-a/temporadas/2/episodios/2/`,
    `${SITE}/pt/series/serie-a/temporadas/2/episodios/3/`,
    `${SITE}/pt/series/serie-a/temporadas/3/episodios/1/`,
    `${SITE}/pt/series/serie-a/temporadas/3/episodios/2/`,
  ].sort();
  record(
    27,
    "SITEMAP temporadas: exatamente A1, A2 e B1, em 2 shards de LIMIT=2 (contagem == pagina)",
    JSON.stringify([...temporadas.urls].sort()) === JSON.stringify(esperadasTemporadas) && temporadas.shards === 2,
    `shards=${temporadas.shards} urls=[${temporadas.urls.map((u) => u.replace(`${SITE}/pt/series/`, "")).join(", ")}]`,
  );
  record(
    28,
    "SITEMAP episodios: exatamente os 6 completos, em 3 shards de LIMIT=2 (contagem == pagina)",
    JSON.stringify([...episodios.urls].sort()) === JSON.stringify(esperadosEpisodios) && episodios.shards === 3,
    `shards=${episodios.shards} urls=[${episodios.urls.map((u) => u.replace(`${SITE}/pt/series/`, "")).join(", ")}]`,
  );

  // PAGINA e SITEMAP concordam para TODA temporada e todo episodio do fixture.
  const paginasTemporada: Array<[string, number]> = [
    ["serie-a", 1], ["serie-a", 2], ["serie-a", 3], ["serie-a", 4], ["serie-b", 1], ["tmdb-97000003", 1], ["serie-d", 1],
  ];
  const paginasEpisodio: Array<[string, number, number]> = [
    ["serie-a", 1, 1], ["serie-a", 1, 2], ["serie-a", 1, 3], ["serie-a", 1, 4],
    ["serie-a", 2, 1], ["serie-a", 2, 2], ["serie-a", 2, 3], ["serie-a", 3, 1], ["serie-a", 3, 2],
    ["serie-a", 4, 1], ["serie-b", 1, 1], ["tmdb-97000003", 1, 1], ["serie-d", 1, 1],
  ];
  const divergentes: string[] = [];
  for (const [slug, t] of paginasTemporada) {
    const pagina = await seams.getSeasonPageData(slug, t);
    const noSitemap = temporadas.urls.includes(`${SITE}/pt/series/${slug}/temporadas/${t}/`);
    if (pagina === null || pagina.seo.robots.index !== noSitemap) divergentes.push(`${slug} T${t}`);
  }
  for (const [slug, t, e] of paginasEpisodio) {
    const pagina = await seams.getEpisodePageData(slug, t, e);
    const noSitemap = episodios.urls.includes(`${SITE}/pt/series/${slug}/temporadas/${t}/episodios/${e}/`);
    if (pagina === null || pagina.seo.robots.index !== noSitemap) divergentes.push(`${slug} T${t}E${e}`);
  }
  record(
    29,
    `PAGINA e SITEMAP dao o mesmo veredito para as ${paginasTemporada.length} temporadas e os ${paginasEpisodio.length} episodios`,
    divergentes.length === 0,
    divergentes.length === 0 ? "todos" : `divergem: ${divergentes.join(", ")}`,
  );

  // Shard acima do total continua 404, e shard invalido tambem.
  record(30, "shard acima do total -> null (episodes-99)", (await seams.getSitemapShardXml("sitemap-pt-BR-episodes-99.xml", { limit: LIMIT })) === null, "null");
  record(31, "shard invalido (pagina 0 / tipo desconhecido) -> null", (await seams.getSitemapShardXml("sitemap-pt-BR-seasons-0.xml", { limit: LIMIT })) === null && (await seams.getSitemapShardXml("sitemap-pt-BR-temporada-1.xml", { limit: LIMIT })) === null, "null");

  // Prova de LIMIT no banco, num tipo que tem dado de verdade nesta fixture.
  const prismaClientPath = dbRequire.resolve("@prisma/client");
  const prismaMod = (await import(pathToFileURL(prismaClientPath).href)) as {
    PrismaClient: new (opts: unknown) => unknown;
  };
  const logged = new prismaMod.PrismaClient({ log: [{ emit: "event", level: "query" }] }) as {
    $on: (event: string, cb: (e: { query: string }) => void) => void;
    $disconnect: () => Promise<void>;
  };
  const captured: string[] = [];
  logged.$on("query", (e) => captured.push(e.query));
  const shardLimitado = await seams.getSitemapShardXml("sitemap-pt-BR-series-1.xml", { limit: LIMIT }, logged);
  await logged.$disconnect();
  const hasLimit = captured.some((q) => /limit/i.test(q));
  // As tabelas de TODO tipo que nao e este. `tv_shows` e `slugs` sao esperadas.
  const noOtherTypes = !captured.some((q) =>
    /\bmovies\b|\bpeople\b|\bseasons\b|\bepisodes\b|\barticle_translations\b|\btmdb_images\b|\btmdb_videos\b/i.test(q),
  );
  const sqlResumo = captured.map((q) => q.replace(/\s+/g, " ").slice(0, 90)).join(" | ");
  record(32, "prova LIMIT no banco: shard de series aplica LIMIT e nao carrega outros tipos", shardLimitado !== null && captured.length > 0 && hasLimit && noOtherTypes, `queries=${captured.length}, limit=${hasLimit}, single=${noOtherTypes} :: ${sqlResumo}`);

  await runDemandChecks(prisma, seams);

  // ---- Seguranca JSON-LD --------------------------------------------------
  const js1 = seams.serializeJsonLd({ name: "</script><script>alert(1)</script>" });
  record(33, "JSON-LD neutraliza </script> (sem < > crus)", !js1.includes("</script>") && !js1.includes("<") && !js1.includes(">") && js1.includes("\\u003c"), "ok");
  const sep = `a${String.fromCharCode(0x2028)}b${String.fromCharCode(0x2029)}c`;
  const js2 = seams.serializeJsonLd({ t: sep, amp: "x & y" });
  record(34, "JSON-LD escapa & e U+2028/U+2029", js2.includes("\\u0026") && js2.includes("\\u2028") && js2.includes("\\u2029") && !js2.includes(String.fromCharCode(0x2028)), "ok");
}

async function main(): Promise<void> {
  const port = await freePort();
  const dataDir = mkdtempSync(path.join(tmpdir(), "screena-se-pg-"));
  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: "postgres",
    password: "postgres",
    port,
    persistent: true,
    // UTF8 explicito: no Windows o initdb herda o locale do SO (WIN1252), e o
    // fixture tem titulo em hangul (a serie tmdb-N do portao D3).
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
  });
  const url = `postgresql://postgres:postgres@127.0.0.1:${port}/screena_se_validation?schema=public`;
  const maskedUrl = `postgresql://postgres:****@127.0.0.1:${port}/screena_se_validation?schema=public`;
  console.log(`\n=== Postgres efemero (embedded) :${port} | ${maskedUrl} ===\n`);

  let started = false;
  let disconnect: (() => Promise<void>) | undefined;
  try {
    await pg.initialise();
    await pg.start();
    started = true;
    await pg.createDatabase("screena_se_validation");

    process.env.DATABASE_URL = url;
    const env = { ...process.env, DATABASE_URL: url };

    console.log("--- prisma migrate deploy (schema existente; sem migration nova) ---");
    await runChild("node", [prismaBin(), "migrate", "deploy", "--schema", dbSchema], { env, stdio: "inherit", cwd: dbDir });
    record(1, "migrate deploy aplica sem erro", true, "ok");

    console.log("--- prisma db seed (idiomas/paises/fontes) ---");
    await runChild("node", [prismaBin(), "db", "seed", "--schema", dbSchema], { env, stdio: "inherit", cwd: dbDir });
    record(2, "db:seed roda sem erro", true, "ok");

    console.log("\n--- rotas de temporada/episodio no banco real ---");
    const dbServer = (await import("@screena/db/server")) as {
      getPrismaClient: () => PrismaLike;
      disconnectPrisma: () => Promise<void>;
    };
    disconnect = dbServer.disconnectPrisma;
    const seasonMod = (await import("../src/server/season-page.ts")) as Pick<Seams, "getSeasonPageData">;
    const episodeMod = (await import("../src/server/episode-page.ts")) as Pick<Seams, "getEpisodePageData">;
    const sitemapMod = (await import("../src/server/seo/sitemap-index.ts")) as Pick<
      Seams,
      "getSitemapIndexXml" | "getSitemapShardXml"
    >;
    const seoMod = (await import("@screena/seo")) as Pick<Seams, "serializeJsonLd">;

    const seams: Seams = {
      getSeasonPageData: seasonMod.getSeasonPageData,
      getEpisodePageData: episodeMod.getEpisodePageData,
      getSitemapIndexXml: sitemapMod.getSitemapIndexXml,
      getSitemapShardXml: sitemapMod.getSitemapShardXml,
      serializeJsonLd: seoMod.serializeJsonLd,
    };

    const prisma = dbServer.getPrismaClient();
    await runChecks(prisma, seams);
  } catch (e) {
    record(0, "execucao", false, (e as Error).message.split("\n")[0]);
  } finally {
    if (disconnect) await disconnect();
    if (started) await pg.stop();
    delete process.env.DATABASE_URL;
    try {
      rmSync(dataDir, { recursive: true, force: true, maxRetries: 40, retryDelay: 250 });
    } catch (e) {
      console.warn(`Aviso: dir temporario nao removido agora (${(e as Error).message.split("\n")[0]}); sera limpo pelo SO.`);
    }
    console.log("\n=== Postgres efemero derrubado e dir temporario liberado ===");
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\nRESUMO: ${results.length - failed.length}/${results.length} checks OK.`);
  if (failed.length > 0) {
    console.error("FALHAS:", failed.map((f) => `${f.n}.${f.name}`).join(" | "));
    process.exit(1);
  }
  console.log("Resultado: PASSOU. Rotas de temporada/episodio validadas lendo PostgreSQL real (sitemap paginado no banco).");
}

main().catch((e) => {
  console.error("Erro fatal:", e);
  process.exit(1);
});
