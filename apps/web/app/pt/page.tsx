import type { Metadata } from 'next'

import {
  organizationId,
  publicHomeUrl,
  publishingPrinciplesUrl,
  serializeJsonLd,
  siteRootUrl,
  websiteId,
} from '@screena/seo'

import { HomeLike } from '../_components/home-like'
import type { EntityCard } from '../../src/lib/entity-index-presenter'
import {
  countPopulatedSections,
  evaluatePortalIndexability,
  HOME_ENTITY_CARD_LIMIT,
  HOME_NEWS_CARD_LIMIT,
  takeSectionCards,
} from '../../src/lib/portal-presenter'
import { excludeEditorialHighlights } from '../../src/lib/home-editorial-presenter'
import { hasEnoughUpcoming } from '../../src/lib/home-upcoming-presenter'
import { RANKING_TABS } from '../../src/lib/popular-rankings'
import { getPopularRankings } from '../../src/server/popular-rankings'
import { CINERIE_ORGANIZATION_LOGO } from '../../src/lib/brand-logos'
import {
  GENERAL_CONTACT_EMAIL,
  OFFICIAL_PROFILES,
  PRIVACY_CONTACT_EMAIL,
  SITE_CONTROLLER,
  SITE_CONTROLLER_ADDRESS,
} from '../../src/lib/institutional-facts'
import {
  ABOUT_PATH,
  AUTHORS_INDEX_PATH,
  CONTACT_PATH,
  EDITORIAL_POLICY_PATH,
} from '../../src/lib/routes'
import { HOME_PATH, SITE_URL, canonicalPublicUrl, publicRobots } from '../../src/lib/site'
import { socialMetadata } from '../../src/lib/social-metadata'
import { getHomeCatalogData } from '../../src/server/home-catalog'
import { getHomeEditorialHighlights } from '../../src/server/home-editorial'
import { getHomeHeroSlides } from '../../src/server/home-hero'
import { getHomeTickerItems } from '../../src/server/home-ticker'
import { getHomeUpcomingMixed } from '../../src/server/home-upcoming'
import { getNewsIndexData } from '../../src/server/news-pages'
import { LIVE_SURFACE, surfaceSnapshot } from '../../src/server/surface-cache'
import '../_components/home-like.css'

/**
 * Home pública pt-BR — tela 02 do handoff canônico, renderizada pelo template
 * compartilhado `HomeLike` (a MESMA composição é reusada pelas categorias,
 * tela 04, EX-04-dual). Na home, as DUAS bandas (filmes e séries) aparecem —
 * e o trilho "Em breve" segue a mesma regra: aqui ele é MISTO
 * (`getHomeUpcomingMixed`), enquanto `/pt/filmes/` mostra só filmes e
 * `/pt/series/` só séries.
 *
 * "Seu mês em números" e o bookmark dos cards são canônicos e REAIS: a faixa
 * de stats é boundary autenticado no cliente (dado pessoal nunca entra no
 * cache público; anônimo = convite honesto) e o bookmark liga no Backend C
 * (watchlist = UserWatchState.planned) com UMA busca compartilhada por página.
 */

/**
 * `force-dynamic` — E DELIBERADO, e o motivo NAO e mais "ninguem pensou nisso".
 *
 * ============================================================================
 * POR QUE ESTA ROTA NAO PODE TER CACHE DE ROTA (ISR), MEDIDO
 * ============================================================================
 * Trocar isto por `export const revalidate = N` torna a rota elegivel a
 * prerender — e o Next prerenderiza caminho FIXO no `next build`. O release
 * (`Dockerfile`, linha do `pnpm --filter @screena/web build`) roda o build SEM
 * `DATABASE_URL` e sem env publica, de proposito (ver o bloco de comentario la:
 * env assada no build ja causou dois furos de fail-open). Tentado nesta leva:
 *
 *   Error occurred prerendering page "/pt/filmes"
 *   PrismaClientInitializationError: Environment variable not found: DATABASE_URL
 *   Export encountered an error on /pt/filmes/page, exiting the build.
 *
 * As rotas de FICHA (`/pt/filmes/[slug]` e irmas) nao tem esse problema: elas
 * declaram `generateStaticParams` devolvendo `[]`, entao nada e prerenderizado
 * no build e cada URL e gerada na primeira visita — la o ISR esta ligado de
 * verdade nesta leva.
 *
 * O QUE SUBSTITUI O CACHE DE ROTA AQUI: (1) as consultas deixaram de varrer o
 * catalogo inteiro (ver `src/server/entity-indexes.ts` e `src/server/home-hero.ts`)
 * e (2) o snapshot desta superficie e memoizado entre requisicoes por
 * `src/server/surface-cache.ts`. O cabecalho continua `no-store` — e ele e
 * CONSEQUENCIA da rota ser dinamica, nao uma linha nossa.
 *
 * PARA O DONO: dar cache de rota a esta pagina exige um build com banco
 * alcancavel (ou um passo de prerender pos-deploy). E decisao de deploy, nao de
 * codigo — esta registrada em `src/lib/route-cache-policy.ts`.
 */
export const dynamic = 'force-dynamic'

/**
 * O MESMO texto no `<title>` e no `<h1>`. Uma constante, nao duas frases.
 *
 * MEDIDO no Google em 28/09/2026, na primeira vez que a marca apareceu na busca:
 * o `<title>` dizia "Cinerie — filmes, séries, pessoas e notícias" e o H1 dizia
 * "Cinerie — filmes, séries e pessoas". O buscador exibiu o H1 — ou seja, as
 * duas frases competiram e a que estava fora do `<title>` ganhou.
 *
 * O TEXTO mudou em 14/12/2026, a pedido do dono. "Filmes, séries e pessoas"
 * descrevia o catalogo por dentro; quem busca a marca quer saber o que encontra:
 * filmes, series, estreias e noticias.
 *
 * "Onde assistir" fica FORA do titulo e da descricao de proposito: a governanca
 * proibe a home de prometer streaming (`check-invariants.mjs` e
 * `no-fake-streaming-in-ui.test.ts`), e a pagina propria dele ja diz isso.
 */
const HOME_TITLE = 'Cinerie: filmes, séries, estreias e notícias de cinema e TV'
/**
 * A descricao comeca pela marca e cabe inteira no resultado (ate ~155
 * caracteres). Cada item e uma coisa que o site tem: a ficha com sinopse, elenco
 * e trailer; a lista `/pt/em-breve/`; a ficha de pessoa; as noticias.
 *
 * A anterior ("Base editorial de entretenimento em português…") falava do site, e
 * nao do que se acha nele, e punha a marca no fim. O Google a ignorava e montava
 * o trecho com os titulos dos cards — ver `data-nosnippet` em `home-like.tsx`.
 */
const HOME_DESCRIPTION =
  'A Cinerie reúne filmes e séries com sinopse, elenco e trailer, as próximas estreias, a filmografia de atores e diretores e as notícias de cinema e TV.'

// UM no por identidade, com `@id` (auditoria de SEO, M7). A Organization e o
// `publisher` das materias apontam para a home canonica; o WebSite aponta para a
// RAIZ do dominio, que e a unica forma que o Google aceita para o nome do site.
// A regra vive em `@screena/seo` (`site-identity.ts`).
const HOME_ORGANIZATION_JSONLD = {
  '@context': 'https://schema.org',
  // `NewsMediaOrganization` e SUBTIPO de `Organization`: o buscador continua
  // lendo tudo o que lia da marca, e ganha as propriedades de transparencia que
  // ele usa para publicador de noticia. O tipo descreve o que a Cinerie e — ela
  // publica materia assinada, com politica editorial e nota de correcao.
  //
  // POR QUE A IDENTIDADE FICOU MAIOR (22/09/2026): a home dizia apenas nome,
  // URL, logo e politica. Sem quem responde, sem canal e sem `sameAs`, nao ha
  // como o buscador tratar "Cinerie" como uma ENTIDADE — que e o que sustenta o
  // painel de marca e os sitelinks de marca que IMDb, Omelete e IGN mostram.
  // Cada campo abaixo e um fato que o proprio site ja publica em /pt/sobre/ e
  // /pt/contato/; nenhum e afirmacao nova.
  '@type': 'NewsMediaOrganization',
  '@id': organizationId(SITE_URL),
  name: 'Cinerie',
  url: publicHomeUrl(SITE_URL),
  description: HOME_DESCRIPTION,
  knowsLanguage: 'pt-BR',
  // Quem responde pelo site: os MESMOS fatos de /pt/sobre/ (item "Quem responde
  // pela Cinerie") — nome civil, CNPJ e sede.
  legalName: SITE_CONTROLLER.name,
  taxID: SITE_CONTROLLER.cnpj,
  address: { '@type': 'PostalAddress', ...SITE_CONTROLLER_ADDRESS },
  email: GENERAL_CONTACT_EMAIL,
  contactPoint: [
    {
      '@type': 'ContactPoint',
      contactType: 'dúvidas gerais e erros de informação',
      email: GENERAL_CONTACT_EMAIL,
      availableLanguage: 'pt-BR',
    },
    {
      '@type': 'ContactPoint',
      contactType: 'privacidade e dados pessoais',
      email: PRIVACY_CONTACT_EMAIL,
      availableLanguage: 'pt-BR',
    },
  ],
  // Como a organizacao publica: a Politica editorial (auditoria de SEO de
  // 11/09/2026, secao 3.6 — a pagina nao existia).
  publishingPrinciples: publishingPrinciplesUrl(SITE_URL),
  // As quatro paginas de transparencia que EXISTEM, cada uma no seu papel: a
  // secao de correcao da politica, a pagina que diz quem responde, o canal de
  // contato e a lista de quem assina.
  correctionsPolicy: `${SITE_URL}${EDITORIAL_POLICY_PATH}#erros-e-pedidos`,
  ownershipFundingInfo: `${SITE_URL}${ABOUT_PATH}`,
  actionableFeedbackPolicy: `${SITE_URL}${CONTACT_PATH}`,
  masthead: `${SITE_URL}${AUTHORS_INDEX_PATH}`,
  // A marca-mãe em PNG (672x163, entregue em 2026-09-11): raster e acima dos
  // 112 px mínimos que o Google pede para logo de Organization. O SVG anterior
  // era texto com fonte não embutida, 78 px de altura.
  logo: {
    '@type': 'ImageObject',
    url: `${SITE_URL}${CINERIE_ORGANIZATION_LOGO.src}`,
    width: CINERIE_ORGANIZATION_LOGO.width,
    height: CINERIE_ORGANIZATION_LOGO.height,
  },
  // `sameAs` so existe quando ha perfil oficial declarado. Emitir a chave vazia
  // afirmaria "a marca nao esta em lugar nenhum"; omitir nao afirma nada.
  ...(OFFICIAL_PROFILES.length > 0 ? { sameAs: [...OFFICIAL_PROFILES] } : {}),
}

const HOME_WEBSITE_JSONLD = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  '@id': websiteId(SITE_URL),
  name: 'Cinerie',
  // Sem `alternateName`: a unica alternativa seria o proprio dominio, e "cinerie.com"
  // no lugar da marca e justamente o que se quer tirar do resultado.
  // A raiz, e NAO `publicHomeUrl`: com `/pt/` aqui a busca exibia "cinerie.com".
  url: siteRootUrl(SITE_URL),
  inLanguage: 'pt-BR',
  publisher: { '@id': organizationId(SITE_URL) },
}

/**
 * A HOME SÓ DESTACA TÍTULO QUE ESTÁ NO ÍNDICE (decisão do dono, 13/10/2026,
 * depois da recusa do AdSense por "conteúdo de baixo valor"). Toda vitrine de
 * título desta página — hero, faixa de novidades, "Popular essa semana",
 * trilhos em alta e "Em breve" — passa pelo MESMO portão de relevância do
 * sitemap (`src/server/showcase-relevance.ts`). A regra mora nos getters, e vale
 * igual em `/pt/filmes`, `/pt/series` e `/pt/explorar`.
 *
 * O CATALOGO vem guardado entre visitas (`surfaceSnapshot`); as NOTICIAS, nunca:
 * materia retirada do ar tem de sumir na visita seguinte (ver `surface-cache.ts`).
 */
async function getHomeData() {
  const [
    catalog,
    news,
    heroSlides,
    upcomingItems,
    tickerItems,
    editorialHighlights,
    rankings,
  ] = await Promise.all([
    surfaceSnapshot('home-catalog', LIVE_SURFACE, () => getHomeCatalogData()),
    getNewsIndexData(),
    // A home é a UNIÃO: escopo `home` mantém a composição canônica (filmes por
    // ano desc, depois séries) e as duas bandas ligadas — e o trilho "Em breve"
    // segue a mesma regra, com o dataset misto.
    surfaceSnapshot('hero:home', LIVE_SURFACE, () => getHomeHeroSlides('home')),
    surfaceSnapshot('upcoming:mixed', LIVE_SURFACE, () => getHomeUpcomingMixed()),
    surfaceSnapshot('ticker:home', LIVE_SURFACE, () => getHomeTickerItems('home')),
    getHomeEditorialHighlights(),
    surfaceSnapshot('rankings:home', LIVE_SURFACE, () => getPopularRankings('home')),
  ])

  const sourceNews = [
    ...(news.view.featured !== null ? [news.view.featured] : []),
    ...news.view.cards,
  ]
  const seenNews = new Set<string>()
  const newsCards = takeSectionCards(
    sourceNews.filter((card) => {
      if (seenNews.has(card.href)) return false
      seenNews.add(card.href)
      return true
    }),
    HOME_NEWS_CARD_LIMIT,
  )

  // A mesma matéria nunca aparece duas vezes na página: "Destaques de hoje"
  // cede para o bloco "Notícias & entrevistas" (que mostra exatamente estes
  // `newsCards`). Sem compensação — sobrando menos que três, o grid se adapta.
  const dedupedHighlights = excludeEditorialHighlights(
    editorialHighlights,
    new Set(newsCards.map((card) => card.href)),
  )

  const movieCards = catalog.movies
  // "Séries da semana" lê o TRENDING, como "Filmes em alta" — e não mais
  // `seriesIndex.view.cards`, a listagem genérica de séries. Sob aquele rótulo
  // a home exibia o começo do alfabeto (`ربع قرن`, `3RACHA Session`, ...),
  // medido em produção em 2026-08-26. Ver `home-catalog.ts`.
  const seriesWeekCards: EntityCard[] = takeSectionCards(
    catalog.series,
    HOME_ENTITY_CARD_LIMIT,
  )
  const indexability = evaluatePortalIndexability({
    populatedSectionCount: countPopulatedSections([
      heroSlides.length,
      movieCards.length,
      seriesWeekCards.length,
      // Conta o trilho pelo que ele RENDERIZA: abaixo do piso ele não está na
      // página, e uma seção fora da página não é seção populada. O piso vem de
      // `hasEnoughUpcoming` — a MESMA função que o template usa para decidir,
      // para que render e indexabilidade não possam divergir.
      hasEnoughUpcoming(upcomingItems) ? upcomingItems.length : 0,
      newsCards.length,
    ]),
  })

  const rankingPanels = RANKING_TABS.home.map((tab, position) => ({
    tab,
    items: rankings[position]?.items ?? [],
  }))

  return {
    heroSlides,
    movieCards,
    seriesWeekCards,
    upcomingItems,
    newsCards,
    tickerItems,
    editorialHighlights: dedupedHighlights,
    rankingPanels,
    indexability,
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const { indexability } = await getHomeData()
  const shouldIndex = indexability.decision === 'index'
  const homeCanonicalUrl = canonicalPublicUrl(HOME_PATH)
  return {
    title: { absolute: HOME_TITLE },
    description: HOME_DESCRIPTION,
    robots: publicRobots(shouldIndex),
    alternates: {
      canonical: homeCanonicalUrl,
      languages:
        homeCanonicalUrl !== null
          ? { 'pt-BR': homeCanonicalUrl, 'x-default': homeCanonicalUrl }
          : undefined,
    },
    // Cartao social completo, com `og:url` = canonical e o cartao da marca
    // (auditoria de SEO, 11/09/2026: a home saia sem `og:url` e sem imagem).
    ...socialMetadata({
      type: 'website',
      title: HOME_TITLE,
      description: HOME_DESCRIPTION,
      canonicalUrl: homeCanonicalUrl,
    }),
  }
}

export default async function HomePage() {
  const {
    heroSlides,
    movieCards,
    seriesWeekCards,
    upcomingItems,
    newsCards,
    tickerItems,
    editorialHighlights,
    rankingPanels,
  } = await getHomeData()

  return (
    <main data-vertical="home">
      {/* A MESMA constante do `<title>`: duas frases divergiram uma vez. */}
      <h1 className="visually-hidden">{HOME_TITLE}</h1>

      <HomeLike
        adPrefix="home"
        editorialHighlights={editorialHighlights}
        emptyMessage="Ainda não há conteúdo publicado"
        heroSlides={heroSlides}
        movieCards={movieCards}
        newsCards={newsCards}
        rankingPanels={rankingPanels}
        seriesCards={seriesWeekCards}
        showMoviesBand
        showSeriesBand
        tickerItems={tickerItems}
        upcoming={{ items: upcomingItems, vertical: 'mixed', route: HOME_PATH }}
        vertical="home"
      />

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(HOME_ORGANIZATION_JSONLD),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(HOME_WEBSITE_JSONLD) }}
      />
    </main>
  )
}
