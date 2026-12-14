import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

/**
 * Contrato das categorias — ATUALIZADO DELIBERADAMENTE para a tela 04 do
 * canônico (EX-04-dual): "CATEGORY HOME sem layout próprio → home-like +
 * bandas showMoviesBand/showSeriesBand". /pt/filmes e /pt/series deixam de
 * ser listagens de grid e passam a reusar o template HomeLike com dataset,
 * banda e acento por contexto. /pt/pessoas continua índice (EntityIndex).
 * Os contratos de SEO (canonical, robots, CollectionPage, BreadcrumbList,
 * ItemList) continuam pinados.
 */

const ROOT = process.cwd()

function read(relativePath: string): string {
  return readFileSync(path.join(ROOT, relativePath), 'utf8')
}

describe('categorias (tela 04) e índice de pessoas', () => {
  const movies = read('apps/web/app/pt/filmes/page.tsx')
  const series = read('apps/web/app/pt/series/page.tsx')
  const people = read('apps/web/app/pt/pessoas/page.tsx')
  const entityIndex = read('apps/web/app/_components/entity-index.tsx')

  it('filmes/séries reusam o template home-like com a banda do contexto', () => {
    expect(movies).toContain('<HomeLike')
    expect(movies).toContain('adPrefix="filmes"')
    expect(movies).toContain('showMoviesBand')
    expect(movies).toContain('showSeriesBand={false}')
    expect(movies).toContain('data-vertical="movie"')

    expect(series).toContain('<HomeLike')
    expect(series).toContain('adPrefix="series"')
    expect(series).toContain('showMoviesBand={false}')
    expect(series).toContain('showSeriesBand')
    expect(series).toContain('data-vertical="series"')
  })

  /**
   * O ESCOPO É PEDIDO AO LOADER, não filtrado na página.
   *
   * As páginas filtravam a lista da home (`slide.vertical === 'series'`) — e por
   * isso `/pt/series` ficava SEM hero: o corte de cinco slides acontece dentro do
   * loader, filmes entram primeiro, e com 129 filmes com slug canônico em
   * produção nenhuma série chegava à página para ser filtrada. Filtrar depois do
   * corte é o defeito; pedir o escopo antes dele é a correção.
   */
  it('hero e faixa amarela vêm ESCOPADOS do loader, nunca filtrados depois do corte', () => {
    expect(movies).toContain("getHomeHeroSlides('movies')")
    expect(series).toContain("getHomeHeroSlides('series')")
    expect(movies).toContain("getHomeTickerItems('movies')")
    expect(series).toContain("getHomeTickerItems('series')")

    // NEGATIVO: nenhuma das duas pode voltar a cortar a lista da home.
    for (const page of [movies, series]) {
      expect(page).not.toMatch(/slide\.vertical === /)
      expect(page).not.toContain('getHomeHeroSlides()')
      expect(page).not.toContain('getHomeTickerItems()')
    }
  })

  /**
   * A faixa amarela EXISTE nas duas verticais. `/pt/filmes` passava
   * `tickerItems={[]}` — a faixa estava morta por construção, e continuaria
   * vazia mesmo com estreia de filme confirmada hoje no catálogo.
   */
  it('a faixa amarela não nasce morta em nenhuma das duas', () => {
    for (const page of [movies, series]) {
      expect(page).toContain('tickerItems={tickerItems}')
      expect(page).not.toContain('tickerItems={[]}')
    }
  })

  it('mantém metadata, robots, canonical e JSON-LD do índice real', () => {
    for (const page of [movies, series]) {
      expect(page).toMatch(/indexability\.decision === ['"]index['"]/)
      expect(page).toContain('robots: publicRobots(shouldIndex)')
      expect(page).toContain('alternates: { canonical: canonicalUrl }')
      expect(page).toMatch(/["']@type["']:\s*["']CollectionPage["']/)
      expect(page).toMatch(/["']@type["']:\s*["']BreadcrumbList["']/)
      expect(page.match(/application\/ld\+json/g)).toHaveLength(2)
      expect(page.match(/<h1[\s>]/g)).toHaveLength(1)
    }
  })

  /**
   * O ItemList descreve o trilho RENDERIZADO, nao a listagem por ano (auditoria
   * de SEO, 3.4: 0 de 24 titulos do schema apareciam na pagina). A paridade com
   * o HTML e medida em `app/_components/__tests__/home-like-item-list.test.tsx`;
   * aqui se prova que a pagina entrega o MESMO array aos dois lados.
   */
  it('o ItemList sai do mesmo array que o HomeLike renderiza', () => {
    expect(movies).toContain("railItemListJsonLd('Filmes em alta', movieCards)")
    expect(movies).toContain('movieCards={movieCards}')
    expect(series).toContain("railItemListJsonLd('Séries da semana', catalog.series)")
    expect(series).toContain('seriesCards={catalog.series}')
    for (const page of [movies, series]) {
      expect(page).not.toContain('index.view.cards')
    }
  })

  it('pessoas continua um índice fino com o contrato compartilhado', () => {
    // O loader vem pela memoria de vitrine, a mesma porta que o sitemap usa.
    expect(people).toContain('loadPersonIndex')
    expect(read('apps/web/src/server/hub-snapshots.ts')).toContain('getPersonIndexData()')
    expect(people).toContain('<EntityIndex')
    expect(people).toContain('vertical="person"')
    const posterCard = read('apps/web/app/_components/ds.tsx')
    expect(entityIndex.match(/<h1[\s>]/g)).toHaveLength(1)
    expect(entityIndex).toContain('<PosterGrid cards={view.cards} />')
    expect(posterCard).toContain('href={card.href}')
    expect(entityIndex).toMatch(/["']@type["']:\s*["']CollectionPage["']/)
    expect(entityIndex).toMatch(/["']@type["']:\s*["']BreadcrumbList["']/)
    expect(entityIndex).toContain('Ainda não há pessoas publicadas nesta seção.')
  })

  it('componentes do design anterior seguem inexistentes', () => {
    expect(existsSync(path.join(ROOT, 'apps/web/app/_components/category-home.tsx'))).toBe(false)
    expect(existsSync(path.join(ROOT, 'apps/web/app/_components/category-home.module.css'))).toBe(
      false,
    )
  })
})
