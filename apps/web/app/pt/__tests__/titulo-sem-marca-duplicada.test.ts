/**
 * titulo-sem-marca-duplicada.test.ts — a aba nunca diz "Cinerie | Cinerie".
 *
 * O layout raiz aplica o template `%s | Cinerie` a todo `title` de pagina. Tres
 * paginas ja escreviam a marca no proprio titulo, e a conferencia de producao de
 * 22/09/2026 mediu o resultado:
 *
 *   "Sobre a Cinerie | Cinerie"
 *   "Contato da Cinerie | Cinerie"
 *   "Pablo Gameleira: matérias na Cinerie | Cinerie"
 *
 * O conserto e `title.absolute`: o template do Next NAO se aplica a titulo
 * absoluto. Este arquivo chama o `generateMetadata` real de cada pagina e aplica o
 * template como o Next aplica — o que se mede e a string que iria para a aba.
 */

import { describe, expect, it, vi } from 'vitest'

import type { Metadata } from 'next'

vi.mock('../../../src/server/news-pages', () => ({
  getAuthorProfile: async (slug: string, page: number) => ({
    slug,
    name: 'Pablo Gameleira',
    href: '/pt/autores/pablo-gameleira/',
    articleCount: 381,
    latestDateIso: '2026-09-14',
    latestDateLabel: '14 de setembro de 2026',
    articles: [],
    page,
    pageCount: 4,
  }),
}))

/** O template do layout raiz (`apps/web/app/layout.tsx`). */
const TEMPLATE = '%s | Cinerie'

/** A string da aba, como o Next monta: `absolute` ignora o template; string o recebe. */
function tituloDaAba(title: Metadata['title']): string {
  if (typeof title === 'string') return TEMPLATE.replace('%s', title)
  if (title !== null && typeof title === 'object' && 'absolute' in title && title.absolute) {
    return title.absolute
  }
  throw new Error(`forma de title nao prevista: ${JSON.stringify(title)}`)
}

function contaMarca(aba: string): number {
  return aba.split('Cinerie').length - 1
}

describe('titulo da aba sem a marca duplicada', () => {
  it('(1) Sobre', async () => {
    const { generateMetadata } = await import('../sobre/page')
    const aba = tituloDaAba(generateMetadata().title)
    expect(aba).toBe('Sobre a Cinerie')
    expect(contaMarca(aba)).toBe(1)
  })

  it('(2) Contato', async () => {
    const { generateMetadata } = await import('../contato/page')
    const aba = tituloDaAba(generateMetadata().title)
    expect(aba).toBe('Contato da Cinerie')
    expect(contaMarca(aba)).toBe(1)
  })

  it('(3) Autor', async () => {
    const { generateMetadata } = await import('../autores/[slug]/page')
    const meta = await generateMetadata({
      params: Promise.resolve({ slug: 'pablo-gameleira' }),
      searchParams: Promise.resolve({}),
    })
    const aba = tituloDaAba(meta.title)
    expect(aba).toBe('Pablo Gameleira: matérias na Cinerie')
    expect(contaMarca(aba)).toBe(1)
  })

  it('(3b) Autor, pagina numerada: titulo proprio, fora do indice e canonical na pagina do autor', async () => {
    const { generateMetadata } = await import('../autores/[slug]/page')
    const metaDa = (searchParams: Record<string, string>) =>
      generateMetadata({
        params: Promise.resolve({ slug: 'pablo-gameleira' }),
        searchParams: Promise.resolve(searchParams),
      })
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('CINERIE_PUBLIC_SITE_URL', 'https://cinerie.com')
    vi.stubEnv('CINERIE_PUBLIC_INDEXING_ENABLED', 'true')
    try {
      const meta = await metaDa({ pagina: '2' })
      expect(tituloDaAba(meta.title)).toBe('Pablo Gameleira: matérias na Cinerie, página 2')
      expect(meta.robots).toEqual({ index: false, follow: true })
      expect(String(meta.alternates?.canonical)).toMatch(/\/pt\/autores\/pablo-gameleira\/$/)
      expect((await metaDa({})).robots).toHaveProperty('index', true)

      // A chave de emergencia vale para as duas: nada indexa, nada segue.
      vi.stubEnv('CINERIE_PUBLIC_INDEXING_ENABLED', 'false')
      expect((await metaDa({})).robots).toMatchObject({ index: false, follow: false })
      expect((await metaDa({ pagina: '2' })).robots).toMatchObject({ index: false, follow: false })
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('(4) CONTROLE: com o titulo em string, o template duplicaria a marca', () => {
    // Prova que o instrumento mede: e exatamente o que producao mostrava.
    expect(tituloDaAba('Sobre a Cinerie')).toBe('Sobre a Cinerie | Cinerie')
    expect(contaMarca(tituloDaAba('Sobre a Cinerie'))).toBe(2)
  })
})
