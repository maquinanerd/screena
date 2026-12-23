/**
 * other-vertical.test.ts — serie pedida como filme (e o contrario) vai para a ficha
 * certa; na duvida, 404.
 *
 * 801 dos 817 erros 404 do Search Console em 30/10/2026 eram isto
 * (`/pt/filmes/drake-e-josh/`, que e uma serie).
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

interface SlugRow {
  readonly entityType: 'movie' | 'tv'
  readonly entityId: bigint
  readonly slug: string
  readonly isCanonical: boolean
}

let linhas: readonly SlugRow[] = []

vi.mock('@screena/db/server', () => ({
  getPrismaClient: () => ({
    slug: {
      findMany: async ({ where }: { where: { slug: string } }) =>
        linhas.filter((row) => row.slug === where.slug),
      findFirst: async ({ where }: { where: { entityType: string; entityId: bigint } }) =>
        linhas.find(
          (row) =>
            row.entityType === where.entityType && row.entityId === where.entityId && row.isCanonical,
        ) ?? null,
    },
  }),
}))

const { otherVerticalPath } = await import('../../apps/web/src/server/other-vertical')

const serie = (slug: string, isCanonical = true): SlugRow => ({
  entityType: 'tv',
  entityId: 7n,
  slug,
  isCanonical,
})
const filme = (slug: string): SlugRow => ({ entityType: 'movie', entityId: 9n, slug, isCanonical: true })

afterEach(() => {
  linhas = []
})

describe('otherVerticalPath', () => {
  it('(1) serie pedida como filme, e filme pedido como serie', async () => {
    linhas = [serie('drake-e-josh'), filme('a-origem')]
    expect(await otherVerticalPath('movie', 'drake-e-josh')).toBe('/pt/series/drake-e-josh/')
    expect(await otherVerticalPath('tv', 'a-origem')).toBe('/pt/filmes/a-origem/')
  })

  it('(2) apelido antigo vai direto ao canonico, sem dois redirecionamentos', async () => {
    linhas = [serie('kodocha-1996', false), serie('kodocha')]
    expect(await otherVerticalPath('movie', 'kodocha-1996')).toBe('/pt/series/kodocha/')
  })

  it('(3) slug nas DUAS verticais nunca desvia', async () => {
    linhas = [serie('the-passage'), filme('the-passage')]
    expect(await otherVerticalPath('movie', 'the-passage')).toBeNull()
    expect(await otherVerticalPath('tv', 'the-passage')).toBeNull()
  })

  it('(4) a obra existe na vertical pedida, mas a ficha nao abre: 404, nunca volta em circulo', async () => {
    linhas = [filme('sem-ficha')]
    expect(await otherVerticalPath('movie', 'sem-ficha')).toBeNull()
  })

  it('(5) slug que nao existe', async () => {
    expect(await otherVerticalPath('movie', 'nada')).toBeNull()
  })
})
