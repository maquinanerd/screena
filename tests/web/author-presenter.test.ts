/**
 * author-presenter.test.ts — a pagina de autor mostra o que o banco sabe de quem
 * assina, e so isso.
 *
 * Auditoria de SEO de 11/09/2026 (secao 3.6): a assinatura das materias era texto
 * simples, sem pagina de autor, e o `NewsArticle` saia sem `author.url`.
 */

import { describe, expect, it } from 'vitest'

import {
  articleCountLabel,
  AUTHOR_PAGE_SIZE,
  authorHrefOf,
  authorPageCount,
  authorPageHref,
  authorPageNumbers,
  authorSlug,
  authorSpellings,
  buildAuthorSummaries,
  describeAuthorProfile,
  parseAuthorPage,
  type AuthorSignatureRow,
  type AuthorSummaryView,
} from '../../apps/web/src/lib/author-presenter'

function assinatura(
  name: string,
  articleCount: number,
  latestDateIso: string | null = '2026-09-01T12:00:00.000Z',
): AuthorSignatureRow {
  return { name, articleCount, latestDateIso }
}

function unico(rows: readonly AuthorSignatureRow[]): AuthorSummaryView {
  const [author, ...resto] = buildAuthorSummaries(rows)
  if (author === undefined || resto.length > 0) throw new Error('o teste esperava um autor so')
  return author
}

describe('authorSlug', () => {
  it('sem acento, minusculo, palavras ligadas por hifen', () => {
    expect(authorSlug('Pablo Gameleira')).toBe('pablo-gameleira')
    expect(authorSlug('  Redação   Cinerie ')).toBe('redacao-cinerie')
    expect(authorSlug("João D'Ávila")).toBe('joao-d-avila')
  })

  it('nome sem letra ou digito latino nao rende slug — e entao nao ha link', () => {
    expect(authorSlug('—')).toBeNull()
    expect(authorSlug('   ')).toBeNull()
    expect(authorSlug(null)).toBeNull()
    expect(authorHrefOf('—')).toBeNull()
    expect(authorHrefOf(null)).toBeNull()
    expect(authorHrefOf('Pablo Gameleira')).toBe('/pt/autores/pablo-gameleira/')
  })
})

describe('buildAuthorSummaries', () => {
  it('um autor por slug, com a soma das grafias e a grafia da materia mais recente', () => {
    const autores = buildAuthorSummaries([
      assinatura('Ana Souza', 1, '2026-09-01T12:00:00.000Z'),
      assinatura('Pablo Gameleira', 1, '2026-09-02T12:00:00.000Z'),
      assinatura('ana  souza', 1, '2026-09-03T12:00:00.000Z'),
    ])
    expect(autores).toEqual([
      {
        slug: 'ana-souza',
        name: 'ana  souza',
        href: '/pt/autores/ana-souza/',
        articleCount: 2,
        latestDateIso: '2026-09-03T12:00:00.000Z',
        latestDateLabel: '3 de setembro de 2026',
      },
      {
        slug: 'pablo-gameleira',
        name: 'Pablo Gameleira',
        href: '/pt/autores/pablo-gameleira/',
        articleCount: 1,
        latestDateIso: '2026-09-02T12:00:00.000Z',
        latestDateLabel: '2 de setembro de 2026',
      },
    ])
  })

  it('assinatura que nao rende slug nao cria autor', () => {
    expect(buildAuthorSummaries([assinatura(' — ', 5)])).toEqual([])
  })
})

describe('authorSpellings', () => {
  const linhas = [assinatura('Ana Souza', 1), assinatura('ana  souza', 1), assinatura('Beatriz', 1)]

  it('todas as grafias do banco que dao o slug, exatas: e por elas que a consulta filtra', () => {
    expect(authorSpellings(linhas, 'ana-souza')).toEqual(['Ana Souza', 'ana  souza'])
  })

  it('so o slug canonico casa', () => {
    expect(authorSpellings(linhas, 'Ana-Souza')).toEqual([])
    expect(authorSpellings(linhas, 'outro-autor')).toEqual([])
  })
})

describe('paginas de um autor', () => {
  it('100 por pagina; a ultima fica com o resto', () => {
    expect(AUTHOR_PAGE_SIZE).toBe(100)
    expect(authorPageCount(1)).toBe(1)
    expect(authorPageCount(100)).toBe(1)
    expect(authorPageCount(101)).toBe(2)
    expect(authorPageCount(9_300)).toBe(93)
  })

  it('sem parametro e a primeira; o que nao e numero de pagina nao vira pagina', () => {
    expect(parseAuthorPage(undefined)).toBe(1)
    expect(parseAuthorPage('2')).toBe(2)
    for (const invalido of ['0', '-1', '01', '1.5', 'abc', '', ['2', '3']]) {
      expect(parseAuthorPage(invalido), String(invalido)).toBeNull()
    }
  })

  it('a primeira e a propria pagina do autor, sem numero', () => {
    expect(authorPageHref('/pt/autores/ana-souza/', 1)).toBe('/pt/autores/ana-souza/')
    expect(authorPageHref('/pt/autores/ana-souza/', 7)).toBe('/pt/autores/ana-souza/?pagina=7')
  })

  it('oferece a primeira, a ultima, as vizinhas e as dezenas', () => {
    expect(authorPageNumbers(1, 1)).toEqual([1])
    expect(authorPageNumbers(1, 3)).toEqual([1, 2, 3])
    expect(authorPageNumbers(25, 42)).toEqual([1, 10, 20, 24, 25, 26, 30, 40, 42])
  })

  it('TODA pagina e alcancavel a partir da primeira, em poucos cliques', () => {
    const total = 93
    const distancia = new Map([[1, 0]])
    const fila = [1]
    for (let atual = fila.shift(); atual !== undefined; atual = fila.shift()) {
      for (const proxima of authorPageNumbers(atual, total)) {
        if (distancia.has(proxima)) continue
        distancia.set(proxima, (distancia.get(atual) ?? 0) + 1)
        fila.push(proxima)
      }
    }
    expect(distancia.size).toBe(total)
    expect(Math.max(...distancia.values())).toBeLessThanOrEqual(7)
  })
})

describe('textos da pagina de autor', () => {
  it('so fatos que a pagina mostra: quantas materias e a data da mais recente', () => {
    expect(describeAuthorProfile(unico([assinatura('Pablo Gameleira', 1)]))).toBe(
      'Pablo Gameleira assina 1 matéria publicada na Cinerie; a mais recente em 1 de setembro de 2026.',
    )
    expect(describeAuthorProfile(unico([assinatura('Pablo Gameleira', 2)]))).toBe(
      'Pablo Gameleira assina 2 matérias publicadas na Cinerie; a mais recente em 1 de setembro de 2026.',
    )
    expect(describeAuthorProfile(unico([assinatura('Pablo Gameleira', 1, null)]))).toBe(
      'Pablo Gameleira assina 1 matéria publicada na Cinerie.',
    )
  })

  it('contagem no singular e no plural', () => {
    expect(articleCountLabel(1)).toBe('1 matéria')
    expect(articleCountLabel(3)).toBe('3 matérias')
  })
})
