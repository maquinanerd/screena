/**
 * surface-cache.test.ts — a memoria das vitrines: o que ela promete e o que nunca
 * pode entrar nela.
 *
 * Seis paginas diziam, em comentario, que `src/server/surface-cache.ts` memoizava a
 * superficie delas entre requisicoes — e o arquivo nao existia. O bloco "cada hub"
 * abaixo existe para o comentario nao voltar a andar sem o codigo.
 */

import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  createSurfaceCache,
  isSurfaceCacheEnabled,
  LISTING_SURFACE,
  LIVE_SURFACE,
  surfaceSnapshot,
  type SurfacePolicy,
} from '../../apps/web/src/server/surface-cache'
import { REPO_ROOT, readSourceWithoutComments } from '../support/source-text.js'

const POLICY: SurfacePolicy = { freshMs: 100, staleMs: 1_000 }

/** Um loader controlado: cada chamada fica pendente ate o teste resolver. */
function controlledLoader() {
  const pending: { resolve: (v: string) => void; reject: (e: unknown) => void }[] = []
  const load = vi.fn(
    () => new Promise<string>((resolve, reject) => pending.push({ resolve, reject })),
  )
  return { load, pending }
}

const flush = () => new Promise<void>((resolve) => setImmediate(resolve))

describe('createSurfaceCache', () => {
  it('resultado novo: devolve o guardado, sem chamar o loader', async () => {
    let clock = 0
    const cache = createSurfaceCache({ now: () => clock })
    const load = vi.fn(async () => 'a')
    expect(await cache.read('k', POLICY, load)).toBe('a')
    clock = 99
    expect(await cache.read('k', POLICY, load)).toBe('a')
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('resultado velho: responde na hora e recarrega em segundo plano, uma vez so', async () => {
    let clock = 0
    const cache = createSurfaceCache({ now: () => clock })
    await cache.read('k', POLICY, async () => 'a')
    clock = 500
    const { load, pending } = controlledLoader()
    // As duas visitas respondem com a recarga ainda PENDENTE: ninguem esperou por ela.
    expect(await cache.read('k', POLICY, load)).toBe('a')
    expect(await cache.read('k', POLICY, load)).toBe('a')
    expect(load).toHaveBeenCalledTimes(1)
    pending[0]?.resolve('b')
    await flush()
    expect(await cache.read('k', POLICY, load)).toBe('b')
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('velho demais: espera a carga em vez de mostrar o dado vencido', async () => {
    let clock = 0
    const cache = createSurfaceCache({ now: () => clock })
    await cache.read('k', POLICY, async () => 'a')
    clock = 1_000
    expect(await cache.read('k', POLICY, async () => 'b')).toBe('b')
  })

  it('visitas simultaneas sem resultado: uma carga para todas', async () => {
    const cache = createSurfaceCache()
    const { load, pending } = controlledLoader()
    const visitas = Promise.all([1, 2, 3].map(() => cache.read('k', POLICY, load)))
    pending[0]?.resolve('a')
    expect(await visitas).toEqual(['a', 'a', 'a'])
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('recarga que falha: o anterior continua valendo, a falha e avisada e a proxima visita tenta de novo', async () => {
    let clock = 0
    const avisos: string[] = []
    const cache = createSurfaceCache({ now: () => clock, onRefreshError: (key) => avisos.push(key) })
    await cache.read('k', POLICY, async () => 'a')
    clock = 500
    const falha = async (): Promise<string> => {
      throw new Error('banco fora')
    }
    expect(await cache.read('k', POLICY, falha)).toBe('a')
    await flush()
    expect(avisos).toEqual(['k'])
    expect(await cache.read('k', POLICY, async () => 'b')).toBe('a')
    await flush()
    expect(await cache.read('k', POLICY, async () => 'c')).toBe('b')
  })

  it('sem resultado anterior, a falha sobe — e nao fica guardada', async () => {
    const cache = createSurfaceCache()
    await expect(
      cache.read('k', POLICY, async () => {
        throw new Error('banco fora')
      }),
    ).rejects.toThrow('banco fora')
    expect(await cache.read('k', POLICY, async () => 'a')).toBe('a')
  })

  it('chaves diferentes nao se misturam', async () => {
    const cache = createSurfaceCache()
    expect(await cache.read('ticker:movies', POLICY, async () => 'filmes')).toBe('filmes')
    expect(await cache.read('ticker:series', POLICY, async () => 'series')).toBe('series')
  })
})

describe('surfaceSnapshot', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('so liga em producao, e CINERIE_SURFACE_CACHE=off desliga la tambem', () => {
    expect(isSurfaceCacheEnabled({ NODE_ENV: 'production' })).toBe(true)
    expect(isSurfaceCacheEnabled({ NODE_ENV: 'development' })).toBe(false)
    expect(isSurfaceCacheEnabled({ NODE_ENV: 'test' })).toBe(false)
    expect(isSurfaceCacheEnabled({ NODE_ENV: 'production', CINERIE_SURFACE_CACHE: ' OFF ' })).toBe(false)
  })

  it('fora de producao o loader roda sempre; em producao, uma vez por janela', async () => {
    const load = vi.fn(async () => 'a')
    await surfaceSnapshot('teste', LIVE_SURFACE, load)
    await surfaceSnapshot('teste', LIVE_SURFACE, load)
    expect(load).toHaveBeenCalledTimes(2)

    vi.stubEnv('NODE_ENV', 'production')
    await surfaceSnapshot('teste', LIVE_SURFACE, load)
    await surfaceSnapshot('teste', LIVE_SURFACE, load)
    expect(load).toHaveBeenCalledTimes(3)
  })

  it('o que fala de hoje nao passa de uma hora; a listagem, de um dia', () => {
    expect(LIVE_SURFACE.staleMs).toBeLessThanOrEqual(60 * 60 * 1000)
    expect(LISTING_SURFACE.staleMs).toBeLessThanOrEqual(24 * 60 * 60 * 1000)
  })
})

const source = (rel: string) => readSourceWithoutComments(path.join(REPO_ROOT, 'apps/web', rel))

/** Cada hub e os loaders de catalogo que ele le. */
const HUBS: Readonly<Record<string, readonly string[]>> = {
  'app/pt/page.tsx': [
    'getHomeCatalogData',
    'getHomeHeroSlides',
    'getHomeUpcomingMixed',
    'getHomeTickerItems',
    'getPopularRankings',
  ],
  'app/pt/filmes/page.tsx': [
    'getMovieIndexData',
    'getHomeCatalogData',
    'getHomeHeroSlides',
    'getHomeTickerItems',
    'getHomeUpcomingMovies',
    'getPopularRankings',
  ],
  'app/pt/series/page.tsx': [
    'getSeriesIndexData',
    'getHomeCatalogData',
    'getHomeHeroSlides',
    'getHomeTickerItems',
    'getHomeUpcomingSeries',
    'getPopularRankings',
  ],
  'src/server/hub-snapshots.ts': ['getPersonIndexData', 'getWatchBrowseData', 'getAnticipatedData'],
}

describe('cada hub le o catalogo pela memoria', () => {
  it.each(Object.entries(HUBS))('%s', (file, loaders) => {
    const code = source(file)
    for (const loader of loaders) {
      const chamadas = [...code.matchAll(new RegExp(`${loader}\\(`, 'g'))].length
      const guardadas = [
        ...code.matchAll(new RegExp(`surfaceSnapshot\\([^()]*,\\s*\\(\\) =>\\s*${loader}\\(`, 'g')),
      ].length
      expect(chamadas, `${loader} nao e chamado em ${file}`).toBeGreaterThan(0)
      expect(guardadas, `${loader} chamado fora da memoria em ${file}`).toBe(chamadas)
    }
  })

  it.each([
    ['app/pt/pessoas/page.tsx', 'loadPersonIndex'],
    ['app/pt/onde-assistir/page.tsx', 'loadWatchBrowse'],
    ['app/pt/em-breve/page.tsx', 'loadAnticipated'],
  ])('%s usa %s, e o sitemap tambem', (page, loader) => {
    expect(source(page)).toContain(`${loader}()`)
    expect(source('src/server/seo/sitemap-index.ts')).toContain(`${loader}()`)
  })
})

describe('NOTICIA nunca entra na memoria (despublicacao de emergencia)', () => {
  const FILES = [...Object.keys(HUBS), 'app/pt/noticias/page.tsx', 'app/pt/autores/page.tsx', 'app/pt/autores/[slug]/page.tsx']
  const EDITORIAL = /surfaceSnapshot\([^()]*,\s*\(\) =>\s*(?:getNews|getHomeEditorial|getAuthor)\w*\(/

  it('CONTROLE: o padrao reconhece o que ele proibe', () => {
    expect("surfaceSnapshot('news', LIVE_SURFACE, () => getNewsIndexData())").toMatch(EDITORIAL)
  })

  it.each(FILES)('%s', (file) => {
    expect(source(file)).not.toMatch(EDITORIAL)
  })

  it('os loaders editoriais nao usam a memoria por dentro', () => {
    for (const file of ['src/server/news-pages.ts', 'src/server/home-editorial.ts']) {
      expect(source(file), file).not.toContain('surfaceSnapshot')
    }
  })
})
