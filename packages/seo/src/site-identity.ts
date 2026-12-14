/**
 * site-identity.ts — a identidade UNICA da organizacao e do site no JSON-LD. PURO.
 *
 * AUDITORIA DE SEO (11/09/2026, achado M7): `Organization.url` era `/pt/`,
 * `WebSite.url` era `/` e o `publisher` das materias apontava para a origem sem
 * barra — tres enderecos para a mesma organizacao, e nenhum `@id`. Sem `@id` o
 * buscador nao tem como saber que o `publisher` de cada materia e a MESMA
 * `Organization` da home.
 *
 * Agora ha um `@id` por no (`/#organization`, `/#website`). O `@id` e
 * identificador, nao endereco a visitar — o fragmento o separa de qualquer pagina.
 *
 * ============================================================================
 * A URL DO `WebSite` E A RAIZ DO DOMINIO, E NAO A HOME `/pt/` (14/12/2026)
 * ============================================================================
 * A auditoria de 11/09 pos a MESMA URL (`/pt/`) na organizacao e no site. Para a
 * organizacao esta certo. Para o `WebSite` nao: e dele que o Google tira o NOME
 * DO SITE no resultado da busca, e a regra dele e que o `url` seja a home no
 * nivel do dominio ou do subdominio — um subdiretorio (`/pt/`) e declarado NAO
 * suportado. Com `/pt/` ali o buscador descartava a marcacao e escrevia
 * "cinerie.com" no lugar de "Cinerie" (medido na busca em 14/12/2026).
 *
 * A raiz redireciona para `/pt/`, e isso e aceito: o Google segue o redirect e le
 * a marcacao na pagina de destino.
 * https://developers.google.com/search/docs/appearance/site-names
 */

/** A home publica canonica. pt-BR e o unico idioma publicado (invariante 7). */
export const PUBLIC_HOME_PATH = "/pt/";

function trimmedOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, "");
}

/** `@id` do no `Organization`. */
export function organizationId(origin: string): string {
  return `${trimmedOrigin(origin)}/#organization`;
}

/** `@id` do no `WebSite`. */
export function websiteId(origin: string): string {
  return `${trimmedOrigin(origin)}/#website`;
}

/** A URL publica da organizacao (e do `publisher` das materias): a home canonica. */
export function publicHomeUrl(origin: string): string {
  return `${trimmedOrigin(origin)}${PUBLIC_HOME_PATH}`;
}

/**
 * A URL do no `WebSite`: a RAIZ do dominio, com barra. Ver o cabecalho — um
 * subdiretorio aqui faz o buscador ignorar o nome do site.
 */
export function siteRootUrl(origin: string): string {
  return `${trimmedOrigin(origin)}/`;
}

/**
 * `@id` da PESSOA de uma pagina de perfil (a pagina de autor): a URL do perfil
 * com fragmento. O MESMO valor vai no `author` de cada materia e no `mainEntity`
 * da pagina de autor — e assim que o buscador sabe que as duas marcacoes falam da
 * mesma pessoa.
 */
export function profilePersonId(profileUrl: string): string {
  return `${profileUrl.trim()}#person`;
}

/**
 * A Politica editorial publica. O `publishingPrinciples` do no `Organization` — na
 * home e no `publisher` de cada materia — aponta para ela. A rota e a MESMA de
 * `EDITORIAL_POLICY_PATH` (apps/web), amarrada por teste.
 */
export const PUBLIC_EDITORIAL_POLICY_PATH = "/pt/politica-editorial/";

export function publishingPrinciplesUrl(origin: string): string {
  return `${trimmedOrigin(origin)}${PUBLIC_EDITORIAL_POLICY_PATH}`;
}
