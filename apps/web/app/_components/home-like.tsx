import type { ReactNode } from 'react'

import { CardBookmark } from './card-bookmark'
import { EmptyState, SectionTitle } from './ds'
import { HomeEditorialHighlights } from './home-editorial-highlights'
import { HomeHeroCarousel } from './home-hero-carousel'
import { HomeTicker } from './home-ticker'
import { MonthStats } from './month-stats'
import { OpaPrecoAd } from './opapreco-ad'
import { PopularThisWeek, type PopularRankingPanel } from './popular-this-week'
import { Rail } from './rail'
import { SectionBoundary } from './section-boundary'
import { TrailerModal } from './trailer-modal'
import type { EntityCard } from '../../src/lib/entity-index-presenter'
import {
  hasEditorialHighlights,
  type HomeEditorialHighlights as EditorialHighlights,
  type HomeEditorialVertical,
} from '../../src/lib/home-editorial-presenter'
import type { HeroSlide } from '../../src/lib/home-hero-presenter'
import type { HomeTickerItem } from '../../src/lib/home-ticker-presenter'
import {
  hasEnoughUpcoming,
  type HomeUpcomingItem,
} from '../../src/lib/home-upcoming-presenter'
import { newsCategoryLabel, type NewsCardView } from '../../src/lib/news-presenter'
import { decideRouteSection } from '../../src/lib/section-absence'
import { MOVIES_INDEX_PATH, NEWS_INDEX_PATH, SERIES_INDEX_PATH } from '../../src/lib/site'

/**
 * HomeLike — o TEMPLATE home-like do canonico (tela 02), reusado pelas
 * categorias (tela 04, EX-04-dual): "CATEGORY HOME sem layout proprio →
 * home-like + bandas showMoviesBand/showSeriesBand", mudando dataset, acento e
 * logo por contexto (o acento vem do data-vertical da pagina; o logo, do
 * header por rota). Ordem EXATA do 02-home.html.
 *
 * ============ `data-nosnippet`: O TRECHO DA BUSCA NAO SAI DAQUI ============
 *
 * Tudo neste template e vitrine: titulo de obra, "Ver detalhes", numero de
 * ranking, chamada de materia. Como era o UNICO texto das tres paginas, o Google
 * montava o trecho da home com ele — "Filmes em alta · Dia Ruim · … · Ver
 * detalhes. Seu mes em…" (medido na busca em 14/12/2026) — e ignorava a
 * descricao. O atributo tira estes blocos SO do trecho: os links continuam sendo
 * seguidos, o texto continua contando para a relevancia e a indexacao nao muda.
 * Sem ele, a descricao de cada pagina (`meta description`) volta a ser a fonte.
 *
 * Mora num `div` porque o Google so o aceita em `div`, `section` e `span`, e no
 * HTML do SERVIDOR: ele pede que nao seja posto nem tirado por JavaScript.
 * https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag#data-nosnippet-attr
 */

/**
 * O trilho "Em breve" de UMA rota. As três superfícies home-like mostram a
 * MESMA seção com datasets DIFERENTES — e o `vertical`/`route` viajam junto
 * porque, quando o trilho não renderiza, é isso que o log precisa dizer:
 * "`/pt/series/` consultou séries e voltou vazio", não "sumiu".
 */
export interface HomeLikeUpcoming {
  items: readonly HomeUpcomingItem[]
  /** Dataset consultado: só filmes, só séries, ou os dois (home). */
  vertical: 'movie' | 'series' | 'mixed'
  /** Path público da rota, para a linha de log de ausência. */
  route: string
}

export interface HomeLikeProps {
  heroSlides: readonly HeroSlide[]
  /** Novidades reais da faixa amarela (4–5 no cenário completo). */
  tickerItems: readonly HomeTickerItem[]
  /** Matérias publicadas de "Destaques de hoje", por vertical. */
  editorialHighlights: EditorialHighlights
  /** Tab inicial da seção editorial (home = `movies`; categoria = a da rota). */
  editorialInitialVertical?: HomeEditorialVertical
  movieCards: readonly EntityCard[]
  seriesCards: readonly EntityCard[]
  upcoming: HomeLikeUpcoming
  newsCards: readonly NewsCardView[]
  showMoviesBand: boolean
  showSeriesBand: boolean
  /**
   * Prefixo dos ids da rota (home | filmes | series). Tambem e o `content-id`
   * dos slots OpaPreço da pagina.
   */
  adPrefix: string
  emptyMessage: string
  /**
   * "Popular essa semana": as abas DESTA vertical, cada uma com a sua lista ja
   * consultada no servidor. O template nao conhece conjunto de abas nenhum — ele
   * renderiza o que a rota declarou (ver `src/lib/popular-rankings.ts`).
   */
  rankingPanels: readonly PopularRankingPanel[]
  /**
   * Vertical da PAGINA. Governa as seçoes compartilhadas que nao tem dataset
   * proprio nas props: as tabs de "Destaques de hoje" e o recorte de "Seu mês em
   * números".
   */
  vertical: 'home' | 'movies' | 'series'
}

function FreshCard({ card, series = false }: { card: EntityCard; series?: boolean }): ReactNode {
  return (
    <article className={series ? 'fresh-card fresh-card--series' : 'fresh-card'}>
      <div className="fresh-card__head">
        {card.screenScore !== null ? (
          <span className="fresh-card__rating">
            <svg aria-hidden="true" fill="currentColor" height="13" viewBox="0 0 24 24" width="13">
              <path d="M12 2.4l2.92 6.24 6.83.9-5.04 4.73 1.3 6.79L12 17.7l-6.01 3.36 1.3-6.79L2.25 9.54l6.83-.9z" />
            </svg>
            {card.screenScore}
          </span>
        ) : (
          <span aria-hidden="true" />
        )}
        {card.meta !== null ? <span className="fresh-card__meta">{card.meta}</span> : null}
      </div>
      <div className="fresh-card__poster">
        {card.image !== null ? <img alt="" loading="lazy" src={card.image.src} /> : null}
      </div>
      <div className="fresh-card__body">
        <h3 className="fresh-card__title">{card.title}</h3>
        <div className="fresh-card__cta-row">
          {/* Link principal (stretched): o card inteiro navega, DD-19 */}
          <a className="fresh-card__cta fresh-card__link" href={card.href}>
            Ver detalhes
          </a>
          {/* Bookmark REAL (watchlist = UserWatchState.planned, C8) */}
          {card.entityId !== null ? (
            <CardBookmark
              entityId={card.entityId}
              entityType={series ? 'tv' : 'movie'}
              title={card.title}
            />
          ) : null}
        </div>
      </div>
    </article>
  )
}

/**
 * Card do trilho "Em breve".
 *
 * Na home o trilho é MISTO: filme e série lado a lado. Por isso a vertical
 * viaja em CINCO sinais simultâneos, nunca só na cor (invariante 11):
 *
 *   label      -> `item.verticalLabel` ("Filme"/"Série"), texto visível no badge
 *   badge      -> `.glimpse-card__badge`, elemento próprio sobre o thumb
 *   URL        -> `/pt/filmes/{slug}/` vs `/pt/series/{slug}/` (vem do presenter)
 *   breadcrumb -> a rota de destino já carrega o seu
 *   schema     -> `Movie` vs `TVSeries` na ficha de destino
 *
 * O acento (`data-vertical`) é o SEXTO sinal, de reforço — se ele sumisse, o
 * card continuaria dizendo o que é.
 */
function GlimpseCard({ item }: { item: HomeUpcomingItem }): ReactNode {
  return (
    <article className="glimpse-card" data-vertical={item.vertical}>
      {item.imageUrl !== null ? (
        <img alt="" className="glimpse-card__img" loading="lazy" src={item.imageUrl} />
      ) : null}
      <span className="glimpse-card__scrim" />
      <span className="glimpse-card__badge" data-vertical={item.vertical}>
        {item.verticalLabel}
      </span>
      {/* Trailer: só existe com licença aprovada (`display_allowed`). Sem ela,
          `item.trailer` é null e o card fica EXATAMENTE como está hoje — sem
          botão, sem espaço reservado, sem promessa. A pílula "Ver ficha" da
          linha de baixo não muda: são dois destinos, não um substituindo o
          outro. */}
      {item.trailer !== null ? (
        <span className="glimpse-card__playwrap">
          <TrailerModal title={item.title} trailer={item.trailer} />
        </span>
      ) : null}
      <span className="glimpse-card__bookmark">
        {item.entityId !== null ? (
          <CardBookmark
            entityId={item.entityId}
            entityType={item.bookmarkType}
            title={item.title}
            variant="circle"
          />
        ) : null}
      </span>
      <span className="glimpse-card__body">
        <span className="glimpse-card__row">
          <span className="glimpse-card__text">
            <span className="glimpse-card__title">{item.title}</span>
            <span className="glimpse-card__date">
              <svg aria-hidden="true" fill="none" height="13" viewBox="0 0 24 24" width="13">
                <rect
                  height="16"
                  rx="2"
                  stroke="currentColor"
                  strokeWidth="2"
                  width="18"
                  x="3"
                  y="5"
                />
                <path d="M3 10h18M8 3v4M16 3v4" stroke="currentColor" strokeWidth="2" />
              </svg>
              {item.date}
            </span>
          </span>
          {/* Seis links "Ver ficha" iguais não dizem nada fora de contexto: o
              nome acessível carrega título e vertical. */}
          <a
            aria-label={`Ver ficha de ${item.title} (${item.verticalLabel})`}
            className="glimpse-card__watch glimpse-card__link"
            href={item.href}
          >
            Ver ficha
            <svg aria-hidden="true" fill="currentColor" height="13" viewBox="0 0 24 24" width="13">
              <path d="M8 5v14l11-7z" />
            </svg>
          </a>
        </span>
      </span>
    </article>
  )
}

export function HomeLike({
  heroSlides,
  tickerItems,
  editorialHighlights,
  editorialInitialVertical = 'movies',
  movieCards,
  seriesCards,
  upcoming,
  newsCards,
  showMoviesBand,
  showSeriesBand,
  adPrefix,
  emptyMessage,
  rankingPanels,
  vertical,
}: HomeLikeProps): ReactNode {
  const hasRanking = rankingPanels.length > 0
  // OpaPreço Ads: três grades entre as seções (depois de Popular, depois de
  // "Seu mês em números", depois de "Em breve"). A home pede `home-0N`; as
  // listagens de filmes e de séries, `listing-0N`. O contexto é só da página:
  // a rota e a vertical, nenhuma entidade (as grades ficam entre trilhos).
  const adSlots =
    vertical === 'home'
      ? (['home-01', 'home-02', 'home-03'] as const)
      : (['listing-01', 'listing-02', 'listing-03'] as const)
  const adContext = {
    contentId: adPrefix,
    section: vertical === 'movies' ? 'Filmes' : vertical === 'series' ? 'Séries' : null,
  } as const
  // Rotulos pt-BR ("news" -> "Notícia"). Os chips ainda levam todos ao indice
  // de noticias; com UMA categoria so, "Recomendados | news" eram dois links
  // para a mesma pagina fingindo ser filtro — a linha so aparece com duas ou mais.
  const newsCategories = [
    ...new Set(
      newsCards.map((card) => newsCategoryLabel(card.category)).filter((c): c is string => c !== null),
    ),
  ].slice(0, 6)
  const newsLead: NewsCardView | undefined = newsCards[0]
  const hasEditorial = hasEditorialHighlights(editorialHighlights)

  // Trilho "Em breve": ou ele renderiza, ou a linha de log sai — a decisão e o
  // registro são o MESMO ponto (`SectionBoundary`). Um trilho vazio em
  // `/pt/series/` e um trilho que nunca foi ingerido são visualmente idênticos;
  // só o log separa os dois.
  //
  // O piso (`hasEnoughUpcoming`) é parte da decisão, não um `if` à parte: abaixo
  // dele o trilho some COM motivo próprio (`below_upcoming_floor` + a contagem),
  // nunca calado. Um `items.length < 4 && return null` acima daqui devolveria a
  // ausência muda que este bloco existe para impedir.
  const upcomingCount = upcoming.items.length
  const upcomingRendered = hasEnoughUpcoming(upcoming.items)
  const upcomingSection = decideRouteSection(upcomingRendered ? upcoming.items : null, {
    section: 'em-breve',
    reason: upcomingCount === 0 ? 'no_upcoming_title' : 'below_upcoming_floor',
    route: upcoming.route,
    vertical: upcoming.vertical,
    available: upcomingCount,
  })

  // Estado vazio da página conta o trilho pelo que ele RENDERIZA, não pelo que
  // ele tem. Três itens abaixo do piso não são conteúdo publicado na tela.
  const hasContent =
    heroSlides.length +
      movieCards.length +
      seriesCards.length +
      (upcomingRendered ? upcomingCount : 0) +
      newsCards.length +
      // Uma aba com itens ja e conteudo: sem isto, uma pagina cujo unico bloco
      // populado fosse o ranking exibiria "ainda nao ha conteudo" por cima dele.
      rankingPanels.reduce((total, panel) => total + panel.items.length, 0) >
      0 || hasEditorial

  return (
    <div data-nosnippet="">
      {heroSlides.length > 0 ? <HomeHeroCarousel slides={heroSlides} /> : null}

      {/* Faixa amarela: CARROSSEL de novidades reais (episódio, estreia de
          filme, estreia de temporada, chegada ao streaming). Estrutura fixa da
          composição: sem novidade nenhuma ela permanece, em estado neutro. */}
      <HomeTicker items={tickerItems} />

      {/* Destaques de hoje — seção EDITORIAL: três MATÉRIAS publicadas, grid
          1.62fr 1fr 1fr, cards de 460px. `Filmes`/`Séries` são tabs internas
          (não navegam).

          A seção NUNCA some: sem matéria em vertical alguma, ela declara o
          estado vazio ("Ainda não há destaques...") em vez de desaparecer.
          Sumir em silêncio foi exatamente o defeito nº 3 da lista de descarte
          silencioso — a seção existia desde a PR #91 e uma auditoria inteira a
          declarou inexistente porque ela se escondia quando não havia vínculo.
          Estrutura fixa da composição, como o ticker logo acima. */}
      <section
        aria-labelledby={`${adPrefix}-featured-title`}
        className="container"
        style={{ paddingTop: 48, paddingBottom: 10 }}
      >
        <HomeEditorialHighlights
          headingId={`${adPrefix}-featured-title`}
          highlights={editorialHighlights}
          initialVertical={editorialInitialVertical}
          // A página de uma vertical oferece SÓ a sua: `/pt/filmes` não convida
          // o leitor à tab "Séries" (e nem carrega as matérias dela no payload).
          verticals={vertical === 'home' ? ['movies', 'series'] : [editorialInitialVertical]}
        />
      </section>

      {/* Popular essa semana — banda escura com ranking. As abas são REAIS
          (role=tab), cada uma com a sua consulta, e o conjunto vem da vertical
          da rota: filmes = Em cartaz · Streaming · Clássicos; séries = No ar ·
          Streaming · Novas temporadas; home = Filmes · Séries · Streaming ·
          Cinema. Aba vazia mantém a seção e a altura (escondê-la tornaria o
          recorte invisível). */}
      {hasRanking ? (
        <PopularThisWeek
          headingId={`${adPrefix}-popular-title`}
          panels={rankingPanels}
          vertical={vertical}
        />
      ) : null}

      {/* OpaPreço · 1ª grade, depois de Popular. A margem vive no PRÓPRIO slot
          e zera quando ele colapsa (`home-like.css`); desligado, o slot nem
          sai no HTML. */}
      <div className="container">
        <OpaPrecoAd
          className="home-offers home-offers--popular"
          slotKey={adSlots[0]}
          {...adContext}
        />
      </div>

      {/* Filmes em alta — certified-fresh cards (band condicional) */}
      {showMoviesBand && movieCards.length > 0 ? (
        <div className="band" style={{ background: '#FFFFFF' }}>
          <section aria-labelledby={`${adPrefix}-movies-title`} className="band__inner">
            <div className="section-head" style={{ marginBottom: 30 }}>
              <SectionTitle id={`${adPrefix}-movies-title`} title="Filmes em alta" />
              <a className="see-all" href={MOVIES_INDEX_PATH}>
                Ver tudo
              </a>
            </div>
            <Rail className="fresh-rail" label="Filmes em alta">
              {movieCards.map((card) => (
                <FreshCard card={card} key={card.href} />
              ))}
            </Rail>
          </section>
        </div>
      ) : null}

      {/* Seu mês em números — boundary autenticado; anônimo = estado honesto.
          O recorte segue a vertical: numa página de filmes o leitor não vê a
          própria contagem de episódios e séries. */}
      <MonthStats vertical={vertical} />

      {/* OpaPreço · 2ª grade, depois de "Seu mês em números". */}
      <div className="container">
        <OpaPrecoAd
          className="home-offers home-offers--after"
          slotKey={adSlots[1]}
          {...adContext}
        />
      </div>

      {/* Séries da semana — certified-fresh cards (band condicional) */}
      {showSeriesBand && seriesCards.length > 0 ? (
        <div className="band" style={{ background: '#FFFFFF' }}>
          <section aria-labelledby={`${adPrefix}-series-title`} className="band__inner">
            <div className="section-head" style={{ marginBottom: 30 }}>
              <SectionTitle id={`${adPrefix}-series-title`} title="Séries da semana" />
              <a className="see-all" href={SERIES_INDEX_PATH}>
                Ver tudo
              </a>
            </div>
            <Rail className="fresh-rail" label="Séries da semana">
              {seriesCards.map((card) => (
                <FreshCard card={card} key={card.href} series />
              ))}
            </Rail>
          </section>
        </div>
      ) : null}

      {/* Em breve (Get a Glimpse) — banda escura, cards 332px 16/10.
          MESMA seção nas três rotas home-like; o que muda é o dataset:
          /pt/filmes/ = só filmes, /pt/series/ = só séries, /pt/ = os dois. */}
      <SectionBoundary decision={upcomingSection}>
        {(items) => (
          <div className="band band--dark" style={{ marginTop: 56 }}>
            <section aria-labelledby={`${adPrefix}-upcoming-title`} className="band__inner">
              <div className="glimpse-head">
                <div>
                  <SectionTitle id={`${adPrefix}-upcoming-title`} title="Em breve" />
                  <p className="glimpse-head__sub">Próximos lançamentos no catálogo</p>
                </div>
                <a className="see-all" href="/pt/em-breve/">
                  Ver tudo
                </a>
              </div>
              <Rail className="glimpse-rail" dark label="Em breve">
                {items.map((item) => (
                  <GlimpseCard item={item} key={item.href} />
                ))}
              </Rail>
            </section>
          </div>
        )}
      </SectionBoundary>

      {/* OpaPreço · 3ª grade, depois de "Em breve" e antes de Notícias. */}
      <div className="container">
        <OpaPrecoAd
          className="home-offers home-offers--after"
          slotKey={adSlots[2]}
          {...adContext}
        />
      </div>

      {/* Notícias & entrevistas — chips + lead 430 + grade 2x2 */}
      {newsCards.length > 0 ? (
        <div className="band" style={{ background: '#FFFFFF' }}>
          <section aria-labelledby={`${adPrefix}-news-title`} className="band__inner">
            <div className="section-head" style={{ marginBottom: 0 }}>
              <SectionTitle id={`${adPrefix}-news-title`} title="Notícias & entrevistas" />
              <a className="see-all" href={NEWS_INDEX_PATH}>
                Ver tudo
              </a>
            </div>
            <p className="hnews-sub">
              Crônicas do cinema: lançamentos, bastidores e entrevistas do mundo dos filmes e
              séries
            </p>
            {newsCategories.length > 1 ? (
              <ul className="hnews-chips">
                <li>
                  <a aria-current="true" href={NEWS_INDEX_PATH}>
                    Recomendados
                  </a>
                </li>
                {newsCategories.map((category) => (
                  <li key={category}>
                    <a href={NEWS_INDEX_PATH}>{category}</a>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="hnews-grid">
              {newsLead !== undefined ? (
                <a className="hnews-lead" href={newsLead.href}>
                  {newsLead.image !== null ? (
                    <img
                      alt=""
                      className="hnews-lead__img"
                      loading="lazy"
                      src={newsLead.image.src}
                    />
                  ) : null}
                  <span className="hnews-lead__scrim" />
                  <span className="hnews-lead__body">
                    <h3 className="hnews-lead__title">{newsLead.title}</h3>
                    {newsLead.deck !== null ? (
                      <p className="hnews-lead__sub">{newsLead.deck}</p>
                    ) : null}
                  </span>
                </a>
              ) : null}
              <div className="hnews-side">
                {newsCards.slice(1, 5).map((card) => (
                  <a className="hnews-card" href={card.href} key={card.href}>
                    {card.image !== null ? (
                      <img alt="" className="hnews-card__img" loading="lazy" src={card.image.src} />
                    ) : null}
                    <span className="hnews-card__scrim" />
                    {/* Só o título: o canônico tirou o resumo dos 4 quadradinhos. */}
                    <span className="hnews-card__body">
                      <h3 className="hnews-card__title">{card.title}</h3>
                    </span>
                  </a>
                ))}
              </div>
            </div>
          </section>
        </div>
      ) : null}

      {/* Sem anúncio depois de "Notícias & entrevistas": as duas grades que o
          canônico tinha aqui foram removidas a pedido (OPAPRECO-SLOT-MAP.md,
          "Removidos a pedido"). O respiro de 56px antes do rodapé fica. */}
      <div aria-hidden="true" style={{ paddingBottom: 56 }} />

      {!hasContent ? (
        <div className="container section">
          <EmptyState title={emptyMessage}>
            <p>Volte em breve: o catálogo e a redação da Cinerie estão em preparação.</p>
          </EmptyState>
        </div>
      ) : null}
    </div>
  )
}
