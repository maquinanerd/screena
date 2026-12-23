/**
 * author-presenter.ts — quem assina as materias, e a pagina de cada assinatura. PURO.
 *
 * AUDITORIA DE SEO (11/09/2026, secao 3.6): nao existia pagina de autor. A
 * assinatura das materias ("por Pablo Gameleira") era texto simples, e por isso o
 * `NewsArticle` saia sem `author.url` — omissao correta enquanto nao houvesse
 * para onde apontar.
 *
 * ============================================================================
 * O QUE UMA PAGINA DE AUTOR SABE — E SO ISSO
 * ============================================================================
 * De quem escreve, o banco publico guarda uma coisa: `articles.author_name`. Nao
 * ha biografia, foto, cargo nem credencial. A pagina mostra o nome que assina e
 * as materias no ar com essa assinatura, e nada alem — inventar qualquer uma das
 * outras coisas seria fabricar autoridade.
 *
 * As materias sao as MESMAS da listagem (`buildPublishableNewsCards`): o mesmo
 * gate de publicacao, licenca e atribuicao. Um autor so tem pagina enquanto
 * tiver ao menos uma materia no ar — e toda materia no ar esta numa das paginas do
 * seu autor, entao o link da assinatura nunca leva a 404.
 *
 * EM PAGINAS DE {@link AUTHOR_PAGE_SIZE} (23/12/2026). Ate entao uma pagina so
 * listava tudo: com 9.300 materias da mesma assinatura eram 5,6 MB de HTML e 12,9 s
 * de espera, e o Google rastreou e nao indexou. As paginas numeradas
 * (`?pagina=2`) existem para se chegar as materias antigas: saem `noindex, follow`
 * e fora do sitemap; a do autor, sem numero, e a unica que indexa.
 *
 * ============================================================================
 * O SLUG
 * ============================================================================
 * Sai do nome: sem acento, minusculo, o que nao e letra ou digito vira hifen.
 * Duas grafias que dao o mesmo slug ("Ana Souza", "ana  souza") sao a mesma
 * pagina, e o nome exibido e o da materia mais recente. Nome sem letra ou digito
 * latino nao rende slug — e entao nao ha link, em vez de um link para lugar
 * nenhum.
 */

import { formatNewsDate, type NewsCardView } from "./news-presenter";
import { authorPath, parseRouteNumber } from "./routes";

/** Marcas combinantes, escritas ESCAPADAS (mesma decisao de `group-label-rule.ts`). */
const COMBINING_MARKS = /[̀-ͯ]/gu;

/** O slug da pagina de autor de uma assinatura, ou `null` quando o nome nao rende um. */
export function authorSlug(name: string | null): string | null {
  if (name === null) return null;
  const slug = name
    .normalize("NFD")
    .replace(COMBINING_MARKS, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug === "" ? null : slug;
}

/** O caminho da pagina de autor de uma assinatura, ou `null`. */
export function authorHrefOf(name: string | null): string | null {
  const slug = authorSlug(name);
  return slug === null ? null : authorPath(slug);
}

/** Um autor na listagem `/pt/autores/` e no sitemap: quem e, quantas materias, de quando. */
export interface AuthorSummaryView {
  readonly slug: string;
  /** O nome como assina a materia mais recente. */
  readonly name: string;
  readonly href: string;
  readonly articleCount: number;
  /** Data da materia mais recente, ou `null` quando nenhuma tem data. */
  readonly latestDateIso: string | null;
  readonly latestDateLabel: string | null;
}

/** Quantas materias cada pagina de um autor lista. */
export const AUTHOR_PAGE_SIZE = 100;

/** O parametro da pagina numerada: `/pt/autores/{slug}/?pagina=2`. */
export const AUTHOR_PAGE_PARAM = "pagina";

/** Uma pagina de um autor: o resumo dele e as materias daquela pagina. */
export interface AuthorProfileView extends AuthorSummaryView {
  /** Da mais recente para a mais antiga. */
  readonly articles: readonly NewsCardView[];
  /** A pagina mostrada, a partir de 1, e quantas ha. */
  readonly page: number;
  readonly pageCount: number;
}

/** Pela materia mais recente; empate, pelo nome. */
function byLatestThenName(a: AuthorSummaryView, b: AuthorSummaryView): number {
  const ad = a.latestDateIso ?? "";
  const bd = b.latestDateIso ?? "";
  if (ad !== bd) return ad < bd ? 1 : -1;
  if (a.name === b.name) return 0;
  return a.name < b.name ? -1 : 1;
}

/** Uma assinatura como o banco a agrupa: a grafia exata, quantas materias, a data da ultima. */
export interface AuthorSignatureRow {
  readonly name: string;
  readonly articleCount: number;
  readonly latestDateIso: string | null;
}

/**
 * O resumo dos autores a partir das assinaturas JA contadas pelo banco: grafias que
 * dao o mesmo slug viram um autor so, com o nome da grafia mais recente. Assinatura
 * que nao rende slug nao cria autor. Saem pela materia mais recente, e o empate pelo
 * nome — comparacao de codigo, nao `localeCompare`: este modulo e puro e
 * deterministico, e ICU varia de runtime.
 */
export function buildAuthorSummaries(rows: readonly AuthorSignatureRow[]): AuthorSummaryView[] {
  const bySlug = new Map<string, AuthorSignatureRow>();
  for (const row of rows) {
    const name = row.name.trim();
    const slug = authorSlug(name);
    if (slug === null) continue;
    const seen = bySlug.get(slug);
    if (seen === undefined) {
      bySlug.set(slug, { ...row, name });
      continue;
    }
    const newer = (row.latestDateIso ?? "") > (seen.latestDateIso ?? "");
    bySlug.set(slug, {
      name: newer ? name : seen.name,
      articleCount: seen.articleCount + row.articleCount,
      latestDateIso: newer ? row.latestDateIso : seen.latestDateIso,
    });
  }
  return [...bySlug]
    .map(([slug, row]) => ({
      slug,
      name: row.name,
      href: authorPath(slug),
      articleCount: row.articleCount,
      latestDateIso: row.latestDateIso,
      latestDateLabel: formatNewsDate(row.latestDateIso),
    }))
    .sort(byLatestThenName);
}

/**
 * As grafias EXATAS do banco que dao este slug ("Ana Souza", "ana  souza"). E por
 * elas que a consulta acha as materias do autor. So o slug canonico casa.
 */
export function authorSpellings(rows: readonly AuthorSignatureRow[], slug: string): string[] {
  return rows.filter((row) => authorSlug(row.name) === slug).map((row) => row.name);
}

/** Quantas paginas um autor com `articleCount` materias tem. */
export function authorPageCount(articleCount: number): number {
  return Math.max(1, Math.ceil(articleCount / AUTHOR_PAGE_SIZE));
}

/** O numero da pagina pedida: ausente e a primeira; `null` quando nao e um numero de pagina. */
export function parseAuthorPage(raw: string | readonly string[] | undefined): number | null {
  if (raw === undefined) return 1;
  return typeof raw === "string" ? parseRouteNumber(raw) : null;
}

/** O endereco de uma pagina do autor. A primeira e a propria pagina, sem numero. */
export function authorPageHref(href: string, page: number): string {
  return page <= 1 ? href : `${href}?${AUTHOR_PAGE_PARAM}=${page}`;
}

/**
 * As paginas que a navegacao oferece: a primeira, a ultima, as vizinhas e as
 * dezenas. Com 94 paginas, "anterior" e "proxima" sozinhas poriam a materia mais
 * antiga a 93 cliques; com as dezenas, sao no maximo sete.
 */
export function authorPageNumbers(page: number, pageCount: number): number[] {
  const pages = new Set([1, page - 1, page, page + 1, pageCount]);
  for (let ten = 10; ten < pageCount; ten += 10) pages.add(ten);
  return [...pages].filter((n) => n >= 1 && n <= pageCount).sort((a, b) => a - b);
}

/** "1 matéria" / "3 matérias". */
export function articleCountLabel(count: number): string {
  return count === 1 ? "1 matéria" : `${count} matérias`;
}

/**
 * A frase de abertura da pagina de autor, que tambem e a base da meta description.
 * So fatos que a pagina mostra: quantas materias e a data da mais recente.
 */
export function describeAuthorProfile(author: AuthorSummaryView): string {
  const count =
    author.articleCount === 1 ? "1 matéria publicada" : `${author.articleCount} matérias publicadas`;
  const latest =
    author.latestDateLabel === null ? "" : `; a mais recente em ${author.latestDateLabel}`;
  return `${author.name} assina ${count} na Cinerie${latest}.`;
}
