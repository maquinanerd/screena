import type { Metadata } from 'next'
import { notFound, permanentRedirect } from 'next/navigation'
import type { ReactNode } from 'react'

import {
  buildMetaDescription,
  buildSameAs,
  composeCatalogDescriptionSource,
  describeSeriesFactually,
  schemaPeople,
  serializeJsonLd,
  seriesDescriptionLead,
} from '@screena/seo'

import { EntityActions } from '../../../_components/entity-actions'
import { EntitySynopsis } from '../../../_components/entity-synopsis'
import { CinerieScoreCard } from '../../../_components/cinerie-score-card'
import { SectionHead } from '../../../_components/section-head'
import { WatchBrandsRow } from '../../../_components/watch-brands-row'
import { WatchShortcut } from '../../../_components/watch-shortcut'
import { AwardsBand } from '../../../_components/awards-band'
import { OpaPrecoAd } from '../../../_components/opapreco-ad'
import { SectionBoundary } from '../../../_components/section-boundary'
import { RatingsLine } from '../../../_components/ratings-panel'
import { TitleTopCast, type TitleTopPerson } from '../../../_components/title-top-cast'
import { canonicalRedirectPath } from '../../../../src/lib/canonical-redirect'
import { isEditorialReviewPending } from '../../../../src/lib/editorial-review'
import { entityPageImageUrls } from '../../../../src/lib/entity-page-images'
import {
  decideCinerieScore,
  type CinerieScoreView,
} from '../../../../src/lib/cinerie-score-presenter'
import { HERO_SYNOPSIS_MAX_CHARS, heroGenreChips } from '../../../../src/lib/detail-hero'
import { WATCH_ANCHOR_ID, watchBrandsRow } from '../../../../src/lib/watch-brands-row'
import { SimilarTitles } from '../../../_components/similar-titles'
import { TrailerModal } from '../../../_components/trailer-modal'
import { EpisodeList } from '../../../_components/episode-list'

import {
  buildSectionAbsence,
  decideSection,
  type SectionDecision,
} from '../../../../src/lib/section-absence'
import type { SeriesSeasonView } from '../../../../src/lib/series-presenter'
import { NEWS_INDEX_PATH, SITE_URL, gatePublicRobots, seasonPath } from '../../../../src/lib/site'
import { socialArt, socialMetadata } from '../../../../src/lib/social-metadata'
import { getSeriesPageData } from '../../../../src/server/series-page'
import { otherVerticalPath } from '../../../../src/server/other-vertical'
import { buildMediaBand } from '../../../../src/lib/media-band-presenter'
import { imagesGalleryPath, videosGalleryPath } from '../../../../src/lib/routes'
import '../../../_components/detail-hero.css'
import '../../../_components/detail.css'

/**
 * Detalhe de série — tela 07 do canônico (revisão de 2026-10-30): a MESMA barra
 * superior branca do filme (título com o ano + gêneros + sinopse | Cinerie
 * Score + notas externas | Elenco e Equipe) → mosaico de mídia → tira de ações
 * (Minha lista · Avaliar | Onde assistir) → Prêmios → A obra → EPISÓDIOS
 * (catálogo assistível: eyebrow "Catálogo", tabs de temporada à direita, rows
 * com still + número + título + sinopse + chevron) → OpaPreço `detail-01` →
 * Elenco → Notícias relacionadas → Detalhes + Mais como este → OpaPreço
 * `detail-02`. A tela 08 (mobile) é ESTE MESMO template no breakpoint 390
 * (media queries). A seção "Guia Cinerie · Crítica" saiu no canônico novo.
 *
 * Série de ~21k episódios nunca vira 20k nós: só a temporada SELECIONADA
 * renderiza (paginação por temporada já vem do getter).
 *
 * A PALETA É A ÚNICA DIFERENÇA VISUAL para o filme, e ela vive em CSS
 * (`[data-vertical='series']`), não duplicada aqui. A diferenciação NUNCA
 * depende só da cor (invariante 11): label "Série" + badge + breadcrumb +
 * schema `TVSeries` + URL `/pt/series/`.
 *
 * O botão "Ver no celular" saiu do próprio canônico. As mesmas ausências e
 * divergências da página de filme valem aqui (Cinerie Score, "Original
 * Screen", selo mantido, marcas de nota pela licença) — ver o cabeçalho de
 * `filmes/[slug]/page.tsx` e docs/frontend/DESIGN-DELTA-detalhe.md.
 */

/**
 * ESTA ROTA E DINAMICA DE PROPOSITO — nao ponha `generateStaticParams` aqui.
 *
 * A #245 deu `generateStaticParams` (devolvendo `[]`) a 10 fichas para ligar o
 * `revalidate`. Nas outras 9 isso foi ganho puro. Aqui NAO: esta e a UNICA
 * ficha que le `searchParams` (o `?temporada=`, logo abaixo em
 * `seasonNumberFromQuery`), e as duas coisas juntas quebram a pagina.
 *
 * MEDIDO (2026-08-28, producao): `/pt/series/{slug}/` respondia 500 em toda
 * serie, enquanto `/pt/filmes/{slug}/`, `/pt/series/{slug}/imagens` e
 * `/pt/series/{slug}/temporadas/{n}/` respondiam 200. Log do Next 15.5.19:
 *
 *   Dynamic server usage: Route /pt/series/[slug] couldn't be rendered
 *   statically because it used `await searchParams`, `searchParams.then`, or
 *   similar. digest: DYNAMIC_SERVER_USAGE
 *   Error: Page changed from static to dynamic at runtime /pt/series/{slug},
 *   reason: `await searchParams`, `searchParams.then`, or similar
 *   https://nextjs.org/docs/messages/app-static-to-dynamic-error
 *
 * O `generateStaticParams` classifica a rota como SSG no build (a tabela do
 * `next build` mostra `●`). Como ele devolve `[]`, nada e renderizado la e o
 * Next nao tem como descobrir que a pagina le a query. Na PRIMEIRA visita em
 * producao o Next tenta gerar o HTML estatico, esbarra no `searchParams` e —
 * diferente do build, onde ele apenas rebaixaria a rota para dinamica — nao
 * pode mais reclassificar: lanca e devolve 500.
 *
 * E o 500 e so o sintoma. Cache de ROTA e por PATHNAME: `?temporada=2` e
 * `?temporada=5` compartilhariam o mesmo HTML guardado. Uma rota cujo conteudo
 * depende da query nao pode ser cacheada por rota nem que o Next deixasse.
 *
 * `force-dynamic` (mesma declaracao que `/pt/explorar/` usa, pelo mesmo
 * motivo) torna a leitura da query legal e impede qualquer reclassificacao
 * futura. O `revalidate` foi removido junto: sem `generateStaticParams` ele ja
 * era inerte, e deixa-lo ali so convidaria alguem a "consertar" o cache
 * readicionando a funcao que derrubou o site.
 *
 * PARA RECUPERAR O CACHE DESTA FICHA (fora do escopo desta correcao): dar a
 * "Especiais" (temporada 0) uma rota propria — hoje `seasonPath` recusa
 * `seasonNumber < 1` e o `?temporada=` e o unico caminho ate ela. Sem query na
 * rota, `generateStaticParams` volta a ser seguro aqui.
 */
export const dynamic = 'force-dynamic'

const SERIES_INDEX_PATH = '/pt/series/'
const WORK_BLOCK_TYPES: ReadonlySet<string> = new Set([
  'editorial_intro',
  'summary_without_spoilers',
  'franchise_context',
])
const EPISODE_BLOCK_TYPES: ReadonlySet<string> = new Set(['season_guide', 'episode_context'])

interface SeriesPageParams {
  slug: string
}

interface SeriesPageSearchParams {
  temporada?: string | string[]
}

function seasonNumberFromQuery(value: string | string[] | undefined): number | null {
  const candidate = Array.isArray(value) ? value[0] : value
  if (candidate === undefined || !/^\d+$/.test(candidate)) return null
  const seasonNumber = Number(candidate)
  return Number.isSafeInteger(seasonNumber) ? seasonNumber : null
}

function SeasonGroup({
  season,
  seriesSlug,
}: {
  season: SeriesSeasonView
  seriesSlug: string
}): ReactNode {
  const seasonMeta = [
    season.episodeCountLabel,
    season.airYear !== null ? `estreou em ${season.airYear}` : null,
  ].filter((item): item is string => item !== null)

  return (
    <section
      id={`temporada-${season.seasonNumber}`}
      aria-labelledby={`temporada-${season.seasonNumber}-titulo`}
    >
      <h3 className="visually-hidden" id={`temporada-${season.seasonNumber}-titulo`}>
        {season.title}
      </h3>
      <div className="season-info">
        {seasonMeta.length > 0 ? <span>{seasonMeta.join(' · ')}</span> : null}
      </div>
      {season.overview !== null ? <p className="synopsis-body" style={{ marginTop: 8 }}>{season.overview}</p> : null}
      {season.episodes.length > 0 ? (
        // Client component DE PROPOSITO: o payload RSC leva os dados de cada
        // episodio, e nao a arvore de elementos de cada linha (ver o cabecalho
        // de `EpisodeList`). O HTML do servidor e o mesmo.
        <EpisodeList
          episodes={season.episodes}
          seasonNumber={season.seasonNumber}
          seriesSlug={seriesSlug}
        />
      ) : (
        <p className="muted">Nenhum episódio publicado nesta temporada.</p>
      )}
    </section>
  )
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<SeriesPageParams>
  searchParams: Promise<SeriesPageSearchParams>
}): Promise<Metadata> {
  const [{ slug }, query] = await Promise.all([params, searchParams])
  // A MESMA temporada que o componente pede, de proposito: `getSeriesPageData`
  // e memoizado por `cache()` do React, que compara os ARGUMENTOS. Pedir `null`
  // aqui e `?temporada=7` ali faria a mesma requisicao carregar a serie duas
  // vezes, com dois lotes de consultas ao Postgres.
  const data = await getSeriesPageData(slug, seasonNumberFromQuery(query.temporada))

  if (data === null) {
    return {
      title: 'Série não encontrada',
      robots: { index: false, follow: false },
    }
  }

  const { view, seo, canonicalUrl, genres, cast } = data
  const title =
    view.metaTitle ??
    `${view.title}${view.periodLabel !== null ? ` (${view.periodLabel})` : ''} — Série`
  // Sem sinopse propria no idioma publicado, a descricao e montada com os FATOS
  // que a ficha ja mostra — antes a tag nao saia (auditoria de SEO, achado M4).
  // A descricao COMPOSTA (22/09/2026) — ver a nota gemea na ficha de filme.
  const description =
    buildMetaDescription(
      composeCatalogDescriptionSource({
        editorial: view.editorialMetaDescription,
        lead: seriesDescriptionLead({
          periodLabel: view.periodLabel,
          genres,
          seasonsCount: view.seasonsCount,
          cast: cast.map((member) => member.name),
        }),
        synopsis: view.metaDescription,
      }),
    ) ??
    buildMetaDescription(
      describeSeriesFactually({
        title: view.title,
        periodLabel: view.periodLabel,
        genres,
        seasonsCount: view.seasonsCount,
        cast: cast.map((member) => member.name),
      }),
    )

  const metadata: Metadata = {
    title,
    robots: gatePublicRobots(seo.robots),
    alternates: { canonical: canonicalUrl },
    // A arte que a ficha exibe, sob a mesma licenca (decisao do dono D4): o
    // backdrop, depois o poster; sem nenhum dos dois, a marca.
    ...socialMetadata({
      type: 'video.tv_show',
      title,
      description,
      canonicalUrl,
      images: [
        socialArt(view.media.backdrop, view.title, 'landscape'),
        socialArt(view.media.poster, view.title, 'portrait'),
      ],
    }),
  }
  if (description !== null) metadata.description = description
  return metadata
}

export default async function SeriesPage({
  params,
  searchParams,
}: {
  params: Promise<SeriesPageParams>
  searchParams: Promise<SeriesPageSearchParams>
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams])
  const requestedSeasonNumber = seasonNumberFromQuery(query.temporada)
  const data = await getSeriesPageData(slug, requestedSeasonNumber)
  // Série pedida como filme, ou o contrário: a ficha existe, no outro endereço.
  const elsewhere = data === null ? await otherVerticalPath('tv', slug) : null
  if (elsewhere !== null) permanentRedirect(elsewhere)
  if (data === null) notFound()

  const redirectPath = canonicalRedirectPath(SERIES_INDEX_PATH, slug, data.canonicalSlug)
  if (redirectPath !== null) permanentRedirect(redirectPath)

  const { view, entityId, seo, canonicalUrl, relatedNews, cast, watch, watchAbsence, awards, awardsAbsence, ratings, externalIds, genres, score, fichaFacts, similar, trailer, mediaCounts, mediaBandScenes, firstAirDateIso, lastAirDateIso, ended } =
    data
  // So quando a pagina ESPERA uma decisao — nunca por portao de qualidade, caso
  // tecnico, licenca ou valvula (ver `isEditorialReviewPending`).
  const isUnderReview = isEditorialReviewPending(seo)
  // A linha de gêneros do topo (canônico: "DRAMA · MISTÉRIO · SUSPENSE").
  const genreLine = heroGenreChips(genres).join(' · ')
  const scoreDecision = decideCinerieScore(score)
  // O contexto que os slots OpaPreço mandam para escolher a oferta: o título e
  // os gêneros da ficha. URL canônica e título da página o próprio script lê
  // do <head>. Nada do leitor.
  const adContext = {
    contentId: `series-${entityId}`,
    section: 'Séries',
    tags: [view.title, ...genres],
  } as const

  const editorialBlocks = view.blocks.filter((block) => WORK_BLOCK_TYPES.has(block.blockType))
  const episodeContextBlocks = view.blocks.filter((block) =>
    EPISODE_BLOCK_TYPES.has(block.blockType),
  )
  const castContext = view.blocks.find((block) => block.blockType === 'cast_intro') ?? null
  const newsContext = view.blocks.find((block) => block.blockType === 'news_context') ?? null
  // A REGRA DE ESCOLHA MUDOU DE LUGAR, nao de conteudo: ela vive em
  // `getSeriesPageData` (ver `activeSeason` la), porque e ela que decide quais
  // episodios valem uma consulta — agora so os da temporada desenhada sao
  // lidos. Reaplicar a regra aqui criaria uma segunda copia, e no primeiro
  // ajuste as duas divergiriam: a temporada exibida apareceria sem episodio.
  const selectedSeason =
    view.seasons.find((season) => season.seasonNumber === data.activeSeasonNumber) ?? null
  const visibleCast = cast.slice(0, 6)
  const visibleNews = relatedNews.slice(0, 3)
  // "Elenco e Equipe" do topo: os três primeiros do elenco, com o personagem
  // como papel (o canônico da série não escreve "como"). A criação não está na
  // projeção desta página — nada de nome inventado no terceiro círculo.
  const topPeople: TitleTopPerson[] = visibleCast.slice(0, 3).map((member) => ({
    name: member.name,
    role: member.character,
    href: member.href,
    profile: member.profile,
  }))

  // A BANDA DE MIDIA. Os tres cartoes do canonico voltam porque as rotas de
  // galeria passaram a existir; cada um so entra com destino E com conteudo.
  // Ver `src/lib/media-band-presenter.ts` — inclusive para por que a legenda
  // NAO carrega duracao (o TMDB nao a entrega; `size` e resolucao).
  // `slug` JA e o canonico neste ponto: a rota fez `permanentRedirect`
  // acima quando o pedido veio por um slug antigo.
  const mediaBand = buildMediaBand({
    imagesPath: imagesGalleryPath('series', slug),
    videosPath: videosGalleryPath('series', slug),
    newsAnchor: '#series-news-title',
    newsCount: visibleNews.length,
    imageCount: mediaCounts.images,
    videoCount: mediaCounts.videos,
    backdropUrl: view.media.backdrop?.src ?? null,
    hasTrailer: trailer !== null,
    sceneUrls: mediaBandScenes,
    newsImageUrl: visibleNews[0]?.image?.src ?? null,
  })
  const synopsisLead = editorialBlocks[0] ?? null
  const synopsisRest = editorialBlocks.slice(1)

  // Blocos dirigidos por dado; cada ausência carrega o motivo (section-absence).
  const entityRef = { entityType: 'tv', entityId: String(entityId) } as const
  const ratingsSection = decideSection(ratings, {
    ...entityRef,
    section: 'avaliacoes',
    reason: 'no_authorized_rating',
  })
  // O Cinerie Score do cartao: quem decide e o presenter (piso de 2 fontes +
  // decisao vigente); aqui so se monta a SectionDecision para a ausencia falar
  // com o motivo certo.
  const scoreSection: SectionDecision<CinerieScoreView> = scoreDecision.rendered
    ? { rendered: true, value: scoreDecision.view, absence: null }
    : {
        rendered: false,
        value: null,
        absence: buildSectionAbsence({
          ...entityRef,
          section: 'cinerie-score',
          reason: scoreDecision.reason,
        }),
      }
  const watchSection = decideSection(watch, {
    ...entityRef,
    section: 'onde-assistir',
    // DERIVADO do estado do catálogo, nunca escrito à mão aqui (ver
    // `watchAbsenceReason`): "ninguém está autorizado ainda" é um passo de
    // operação pendente; "este título não está em lugar nenhum" é um fato sobre
    // a obra. Os dois se parecem exatamente iguais na tela, e só o log separa.
    // O `??` nunca é usado: `watchAbsence` só é null quando há painel, e aí
    // `decideSection` não lê o motivo.
    reason: watchAbsence ?? 'no_authorized_provider',
  })
  const awardsSection = decideSection(awards, {
    ...entityRef,
    section: 'premios',
    // DERIVADO do estado do catalogo, nunca escrito a mao aqui: "nao ha faixa
    // exibivel em titulo nenhum" e passo pendente (licenca nao aplicada no
    // banco, promocao nao reexecutada); "este titulo nao ganhou nada" e fato
    // sobre a obra. Os dois sao identicos na tela, e so o log separa.
    // O `??` nunca e usado: `awardsAbsence` so e null quando ha faixa.
    reason: awardsAbsence ?? 'no_awards_source',
  })
  const castSection = decideSection(visibleCast, {
    ...entityRef,
    section: 'elenco',
    reason: 'no_cast',
  })
  const newsSection = decideSection(visibleNews, {
    ...entityRef,
    section: 'noticias',
    reason: 'no_linked_article',
  })

  // "Mais como este" — a segunda coluna da faixa final do canonico, que aqui
  // era um `<div />` VAZIO ocupando metade da faixa em toda serie.
  //
  // O valor e `null` DE PROPOSITO, e nao por esquecimento. O unico parentesco
  // "MAIS COMO ESTE" NA SERIE — o bloco que ate 20/08/2026 nao existia.
  //
  // A recusa anterior estava certa pelo motivo dela: serie nao tem colecao, e
  // `networks`/`production_companies` agrupam milhares de titulos sem parentesco
  // — usar isso seria similaridade falsa, pior que coluna vazia.
  //
  // O que mudou nao foi o criterio: foi o DADO. `recommendations`/`similar`
  // estavam no append de serie desde sempre e eram descartados no normalizador.
  // Agora sao persistidos, e a serie recebe o MESMO sinal do filme — nao um
  // substituto pior para tapar buraco.
  //
  // Sem recomendacao, ou com nenhum alvo no catalogo, `similar` e `null`: a
  // grade colapsa para uma coluna e a ausencia vai para o log, como antes.
  const similarSection = decideSection(similar, {
    ...entityRef,
    section: 'mais-como-este',
    reason: 'no_recommendation_dataset',
  })

  // Espelha a trilha VISIVEL do topo: `Séries / titulo`. O degrau de genero saiu
  // dos dois lados em 11/09/2026 (decisao do dono): apontava para a listagem
  // geral, porque nao existe pagina de genero (auditoria de SEO, M8). Ver a nota
  // gemea na ficha de filme.
  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Séries',
        item: `${SITE_URL}${SERIES_INDEX_PATH}`,
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: view.title,
        item: canonicalUrl,
      },
    ],
  }

  const seriesJsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'TVSeries',
    '@id': canonicalUrl,
    name: view.title,
    url: canonicalUrl,
    mainEntityOfPage: canonicalUrl,
  }
  // Datas COMPLETAS quando o banco as tem (auditoria de SEO: o `TVSeries` saia so
  // com o ano). `endDate` so quando a serie ACABOU: o schema antigo declarava a
  // ultima exibicao como fim de TODA serie, inclusive das que seguem no ar.
  const startDate = firstAirDateIso ?? (view.firstAirYear !== null ? String(view.firstAirYear) : null)
  if (startDate !== null) seriesJsonLd.startDate = startDate
  if (ended) {
    const endDate = lastAirDateIso ?? (view.lastAirYear !== null ? String(view.lastAirYear) : null)
    if (endDate !== null) seriesJsonLd.endDate = endDate
  }
  if (view.metaDescription !== null) seriesJsonLd.description = view.metaDescription
  // O que a ficha MOSTRA (auditoria de SEO, 3.5): a arte, os generos, as
  // contagens de temporada e episodio e o elenco da faixa.
  // A MESMA lista que o shard de sitemap anuncia na URL desta ficha.
  const images = entityPageImageUrls(view.media, SITE_URL)
  if (images.length > 0) seriesJsonLd.image = images
  if (genres.length > 0) seriesJsonLd.genre = genres
  if (view.seasonsCount !== null) seriesJsonLd.numberOfSeasons = view.seasonsCount
  if (view.episodesCount !== null) seriesJsonLd.numberOfEpisodes = view.episodesCount
  const actorList = schemaPeople(visibleCast, SITE_URL)
  if (actorList.length > 0) seriesJsonLd.actor = actorList
  const sameAs = buildSameAs(externalIds, 'tv')
  if (sameAs.length > 0) seriesJsonLd.sameAs = sameAs

  return (
    <main data-vertical="series">
      {/* ===== Barra superior BRANCA (canônico de 2026-10-30: verde = série) =====
          A mesma composição do filme. Os botões e "Onde assistir" desceram
          para a tira logo abaixo do mosaico. */}
      <div className="detail-hero detail-hero--title">
        <div className="detail-container">
          <nav aria-label="Trilha de navegação" className="detail-hero__crumbs">
            <ol>
              <li>
                <a href={SERIES_INDEX_PATH}>Séries</a>
              </li>
              <li aria-current="page">{view.title}</li>
            </ol>
          </nav>

          <div className="title-top">
            <div className="title-top__main">
              <h1 className="title-top__title">
                {view.title}
                {view.firstAirYear !== null ? ` (${view.firstAirYear})` : null}
              </h1>
              <div className="detail-badge-row title-top__kicker">
                {/* O selo da vertical FICA, compacto (invariante 11), mesmo
                    sem estar no canônico novo; o estado da série vai junto. */}
                <span className="detail-badge" data-entity-badge="series">
                  Série
                </span>
                {view.statusLabel !== null ? (
                  <span className="season-info__status">{view.statusLabel}</span>
                ) : null}
                {genreLine !== '' ? <span className="title-top__genres">{genreLine}</span> : null}
              </div>
              {/* Sem guarda por `metaDescription`: ela e `pt-BR`-only, e usa-la
                  como condicao mataria justamente a sinopse em idioma de
                  origem. Quem decide omitir e o proprio componente. O texto
                  completo vive em "A OBRA". */}
              <EntitySynopsis
                maxChars={HERO_SYNOPSIS_MAX_CHARS}
                readMoreHref="#series-work-title"
                synopsis={view.synopsis}
                variant="top"
              />
              {/* Atalho para a tira de servicos, que fica abaixo do mosaico e
                  fora da primeira dobra. Mesmas marcas da tira; sem marca, nada. */}
              {watchSection.rendered ? (
                <WatchShortcut view={watchSection.value} />
              ) : null}
            </div>

            <div className="title-top__score">
              {/* O Score so renderiza com >= 2 fontes contadas e decisao
                  vigente; abaixo do piso a linha de notas ocupa a coluna. */}
              <SectionBoundary decision={scoreSection}>
                {(scoreView) => <CinerieScoreCard view={scoreView} />}
              </SectionBoundary>
              <SectionBoundary decision={ratingsSection} speak>
                {(view) => <RatingsLine view={view} />}
              </SectionBoundary>
            </div>

            <TitleTopCast
              people={topPeople}
              seeAllHref={castSection.rendered ? '#series-cast-title' : null}
            />
          </div>
        </div>
      </div>

      {/* ===== Mídia full-bleed (pôster · TRAILER · cards empilhados) =====
          A banda do canônico. Card sem dado NÃO vira card cinza — ele não
          existe, e os que restarem se redistribuem. Nada carrega antes do
          clique (iframe só dentro do diálogo do TrailerModal). */}
      {view.media.poster !== null || view.media.backdrop !== null ? (
        <div className="media-strip">
          <div
            className="media-strip__grid"
            // A CONTAGEM REAL, e nao 0/1: e ela que o CSS usa para colapsar a
            // grade. Com 0 cartoes a terceira coluna (2fr) ficava declarada e
            // VAZIA — a banda ocupava 2/3 da largura e sobrava branco a direita.
            data-media-cards={mediaBand.cards.length}
          >
            <div className="media-strip__cell">
              {view.media.poster !== null ? (
                <img
                  alt={`Pôster de ${view.title}`}
                  // O poster NAO e o LCP quando ha destaque — ver a mesma nota na
                  // ficha de filme. Sem destaque, ele volta a `high`.
                  fetchPriority={view.media.backdrop === null ? 'high' : 'low'}
                  height={view.media.poster.height}
                  src={view.media.poster.src}
                  width={view.media.poster.width}
                />
              ) : null}
            </div>
            <div className="media-strip__cell" data-trailer={trailer !== null ? 'ready' : undefined}>
              {view.media.backdrop !== null ? (
                <img
                  alt=""
                  // O LCP da ficha em toda largura — carregava `lazy` (medido na
                  // auditoria de SEO, 2026-09-11). Ver a nota na ficha de filme.
                  fetchPriority="high"
                  height={view.media.backdrop.height}
                  src={view.media.backdrop.src}
                  width={view.media.backdrop.width}
                />
              ) : null}
              {trailer !== null ? (
                <span className="media-strip__playwrap">
                  <TrailerModal
                    title={view.title}
                    trailer={trailer}
                    triggerClassName="media-strip__play"
                  />
                </span>
              ) : null}
              {/* Legenda só com trailer real; duração/contagens não renderizam
                  (sem dado de duração; contagem sem galeria é promessa vazia). */}
              {mediaBand.trailerCaption !== null ? (
                <span className="media-strip__caption">{mediaBand.trailerCaption}</span>
              ) : null}
              {/* As CONTAGENS, no canto inferior direito. Reais: vem de
                  `COUNT(*)` nas mesmas condicoes que a galeria usa para listar. */}
              {mediaBand.countsLabel !== null ? (
                <span className="media-strip__counts">{mediaBand.countsLabel}</span>
              ) : null}
            </div>
                        {/* A COLUNA DE CARDS. O canonico desenha TRES — "Imagens e Posteres",
                "Noticias e Eventos" e "Trailers e Teasers" — e ate 21/08/2026 so o
                do meio existia. O comentario antigo dizia a verdade sobre o porque:
                "nao existe rota de galeria de imagens nem de videos". A regra estava
                certa; o que faltava era o DESTINO. As quatro rotas de galeria agora
                existem, e os cartoes voltam porque levam a algum lugar — nao porque o
                canonico os desenha.

                Cada cartao so entra com destino E com conteudo: um cartao de galeria
                vazia gastaria um clique para dizer "ainda nao ha imagens".

                PREMIOS SAIU DAQUI (decisao do dono): a faixa desce para a secao
                propria logo abaixo. */}
            {mediaBand.cards.length > 0 ? (
              <div className="media-strip__stack">
                {mediaBand.cards.map((card) => (
                  <a className="media-strip__cell" href={card.href} key={card.key}>
                    {card.backgroundUrl !== null ? (
                      <img alt="" loading="lazy" src={card.backgroundUrl} />
                    ) : null}
                    <span className="media-strip__caption">{card.label}</span>
                  </a>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* ===== Ações + onde assistir (canônico de 2026-10-30) =====
          DOIS botões (Minha lista + Avaliar) e as marcas licenciadas com a
          MODALIDADE visível (decisão de 2026-08-13). */}
      <div className="detail-container title-actions" id={WATCH_ANCHOR_ID}>
        <div className="title-actions__bar">
          <div className="detail-actions">
            <EntityActions entityType="tv" entityId={entityId} />
          </div>
          <div className="title-actions__watch">
            <p className="title-actions__label">Onde assistir</p>
            <SectionBoundary decision={watchSection} speak>
              {(view) => <WatchBrandsRow brands={watchBrandsRow(view)} />}
            </SectionBoundary>
          </div>
        </div>
      </div>

      {/* ===== Prêmios — a faixa desceu do topo (decisao do dono): vive abaixo
          da banda de mídia. NÃO há mais card dela na banda: ele só ancorava
          aqui, duplicando dentro da faixa uma seção que a página mostra
          inteira um scroll abaixo (decisão do dono, 21/08/2026). ===== */}
      <SectionBoundary decision={awardsSection}>
        {(panel) => (
          <div id="series-awards">
            <AwardsBand credit={panel.credit} vertical="series" view={panel.view} />
          </div>
        )}
      </SectionBoundary>

      {/* ===== A obra =====
          A sinopse COMPLETA vive aqui (o topo mostra três linhas). A abertura
          em destaque só existe quando há texto editorial PRÓPRIO — nunca a
          sinopse repetida em corpo maior. O crédito da sinopse continua o do
          catálogo (rodapé global). */}
      {(synopsisLead !== null || synopsisRest.length > 0 || view.synopsis !== null) ? (
        <section aria-labelledby="series-work-title" className="detail-container" style={{ paddingTop: 60 }}>
          {/* Sem o filete de 16x2 antes do rótulo (canônico de 2026-10-30). */}
          <div className="eyebrow-bar eyebrow-bar--plain">
            <span id="series-work-title">A obra</span>
          </div>
          {synopsisLead !== null ? (
            <p className="synopsis-lead" data-block-type={synopsisLead.blockType}>
              {synopsisLead.content}
            </p>
          ) : null}
          <div data-work-synopsis="full">
            <EntitySynopsis synopsis={view.synopsis} variant="work" />
          </div>
          {synopsisRest.map((block) => (
            <p className="synopsis-body" data-block-type={block.blockType} key={block.blockType}>
              {block.content}
            </p>
          ))}
        </section>
      ) : null}

      {/* ===== Episódios (catálogo assistível) ===== */}
      {view.seasons.length > 0 ? (
        <section aria-labelledby="series-episodes-title" className="detail-container" id="episodios" style={{ paddingTop: 60 }}>
          <div className="section-head" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
            {/* Sem o kicker "Catálogo": o canônico de 2026-10-30 deixou só o
                título. */}
            <SectionHead headingId="series-episodes-title" title="Episódios" />
            {/* Tabs de temporada: links REAIS (rotas dedicadas de temporada,
                com fallback por query) — overflow horizontal no mobile. */}
            {view.seasons.length > 1 ? (
              <nav aria-label="Temporadas" className="season-tabs">
                {view.seasons.map((season) => {
                  const seasonHref =
                    seasonPath(data.canonicalSlug, season.seasonNumber) ??
                    `?temporada=${season.seasonNumber}#episodios`
                  const isSelected = selectedSeason?.seasonNumber === season.seasonNumber
                  return (
                    <a
                      aria-current={isSelected ? 'true' : undefined}
                      href={seasonHref}
                      key={season.seasonNumber}
                    >
                      Temporada {season.seasonNumber}
                    </a>
                  )
                })}
              </nav>
            ) : null}
          </div>
          {episodeContextBlocks.map((block) => (
            <p key={block.blockType} data-block-type={block.blockType}>
              {block.content}
            </p>
          ))}
          {selectedSeason !== null ? (
            <SeasonGroup
              key={selectedSeason.seasonNumber}
              season={selectedSeason}
              seriesSlug={data.canonicalSlug}
            />
          ) : null}
        </section>
      ) : null}

      {/* ===== OpaPreço · detail-01 — depois dos episódios, antes do elenco =====
          A margem vive na classe do PRÓPRIO slot e zera quando ele colapsa
          (`detail.css`); desligado, o slot nem sai no HTML. */}
      <OpaPrecoAd className="title-offers title-offers--mid" slotKey="detail-01" {...adContext} />

      {/* ===== Elenco · faixa visual ===== */}
      <SectionBoundary decision={castSection}>
        {(members) => (
        <section aria-labelledby="series-cast-title" className="detail-container" style={{ paddingTop: 60 }}>
          <div className="section-head" style={{ alignItems: 'flex-end', marginBottom: 26 }}>
            {/* Sem sobrancelha: o canônico de 2026-10-30 deixou só o título. */}
            <SectionHead headingId="series-cast-title" thin="principal" title="Elenco" />
            <a className="detail-see-all" href="/pt/pessoas/">
              Ver elenco completo →
            </a>
          </div>
          {castContext !== null ? (
            <p data-block-type={castContext.blockType}>{castContext.content}</p>
          ) : null}
          <ul className="cast-strip">
            {members.map((member, index) => (
              <li key={`${member.name}-${index}`}>
                {member.href !== null ? (
                  <a className="cast-tile" href={member.href}>
                    <span className="cast-tile__photo">
                      {member.profile !== null ? (
                        <img alt="" loading="lazy" src={member.profile.src} />
                      ) : (
                        <span aria-hidden="true">
                          {member.name
                            .split(' ')
                            .slice(0, 2)
                            .map((part) => part.slice(0, 1))
                            .join('')}
                        </span>
                      )}
                    </span>
                    <p className="cast-tile__name">{member.name}</p>
                    {member.character !== null ? (
                      <p className="cast-tile__role">{member.character}</p>
                    ) : null}
                  </a>
                ) : (
                  <div className="cast-tile">
                    <span className="cast-tile__photo">
                      {member.profile !== null ? (
                        <img alt="" loading="lazy" src={member.profile.src} />
                      ) : (
                        <span aria-hidden="true">
                          {member.name
                            .split(' ')
                            .slice(0, 2)
                            .map((part) => part.slice(0, 1))
                            .join('')}
                        </span>
                      )}
                    </span>
                    <p className="cast-tile__name">{member.name}</p>
                    {member.character !== null ? (
                      <p className="cast-tile__role">{member.character}</p>
                    ) : null}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
        )}
      </SectionBoundary>

      {/* ===== Notícias relacionadas ===== */}
      <SectionBoundary decision={newsSection}>
        {(articles) => (
        <section aria-labelledby="series-news-title" className="detail-container" style={{ paddingTop: 64 }}>
          <div className="section-head" style={{ alignItems: 'flex-end', marginBottom: 26 }}>
            {/* Sem o kicker "Editorial" (canônico de 2026-10-30). */}
            <SectionHead headingId="series-news-title" thin="relacionadas" title="Notícias" />
            <a className="see-all" href={NEWS_INDEX_PATH}>
              Ver tudo
            </a>
          </div>
          {newsContext !== null ? (
            <p data-block-type={newsContext.blockType}>{newsContext.content}</p>
          ) : null}
          <ul className="mnews-grid">
            {articles.map((card) => (
              <li key={card.href}>
                <a className="mnews-card" href={card.href}>
                  <span className="mnews-card__cover">
                    {card.image !== null ? (
                      <img alt="" loading="lazy" src={card.image.src} />
                    ) : null}
                  </span>
                  {/* Cor do kicker por vertical vem do CSS, não de inline. */}
                  {card.category !== null ? (
                    <span className="mnews-card__cat">{card.category}</span>
                  ) : null}
                  <span className="mnews-card__title">{card.title}</span>
                  <span className="mnews-card__meta">
                    {[card.author, card.readTimeLabel]
                      .filter((item): item is string => item !== null)
                      .join(' · ')}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
        )}
      </SectionBoundary>

      {/* ===== Detalhes (ficha 320px) ===== */}
      {fichaFacts.length > 0 ? (
        <section aria-labelledby="series-details-title" className="detail-container" style={{ paddingTop: 64, paddingBottom: 72 }}>
          <div className={similarSection.rendered ? 'ficha-grid' : 'ficha-grid ficha-grid--solo'}>
            <div>
              <div className="eyebrow-bar eyebrow-bar--plain">
                <span id="series-details-title">Detalhes</span>
              </div>
              <dl className="ficha-rows">
                {fichaFacts.map((fact) => (
                  <div className="ficha-row" key={fact.label}>
                    <dt>{fact.label}</dt>
                    <dd>
                      {'people' in fact
                        ? fact.people.map((person, index) => (
                            <span key={person.name}>
                              {index > 0 ? ', ' : null}
                              {person.href !== null ? (
                                <a href={person.href}>{person.name}</a>
                              ) : (
                                person.name
                              )}
                            </span>
                          ))
                        : fact.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
            {/* SEM `once`. A causa deixou de ser uma propriedade do DEPLOY
                ("nao existe dataset para a vertical", identica em toda serie) e
                passou a ser uma propriedade DESTA serie: o TMDB nao recomendou
                nada, ou nenhum alvo esta no catalogo. Agora a repeticao carrega
                informacao — QUAL serie — e silenciar apagaria exatamente o que o
                operador precisa. Mesma regra do filme. */}
            <SectionBoundary decision={similarSection}>
              {(similarView) => (
                <SimilarTitles headingId="series-similar-title" view={similarView} />
              )}
            </SectionBoundary>
          </div>
        </section>
      ) : null}

      {/* ===== OpaPreço · detail-02 — depois de "Mais como este" ===== */}
      <OpaPrecoAd
        className="title-offers title-offers--bottom"
        slotKey="detail-02"
        {...adContext}
      />

      <div className="detail-container">
        {isUnderReview ? (
          <p className="muted" data-editorial-state="in-review">
            Esta página ainda está em revisão editorial.
          </p>
        ) : null}
      </div>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(seriesJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />
    </main>
  )
}
