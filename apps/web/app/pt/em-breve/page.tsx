import type { Metadata } from 'next'

import { serializeJsonLd, websiteId } from '@screena/seo'

import { AnticipatedGrid } from '../../_components/anticipated-grid'
import { EmptyState } from '../../_components/ds'
import { HOME_PATH, SITE_URL, canonicalPublicUrl, publicRobots } from '../../../src/lib/site'
import { socialMetadata } from '../../../src/lib/social-metadata'
import { ANTICIPATED_PATH } from '../../../src/lib/routes'
import { anticipatedIndexable } from '../../../src/server/anticipated'
import { loadAnticipated } from '../../../src/server/hub-snapshots'
import './anticipated.css'

/**
 * Em breve / Mais Aguardados — tela 12 do canônico, estrutura EXATA:
 * head (h1 + total real + tabs de período) → barra filtro/ordenar → grade de
 * Media Anticipation Cards. Dados 100% do PostgreSQL local (pipeline offline
 * de upcoming); estreia sem data NUNCA ganha data inventada (EX-12-nodate) —
 * ela vira o estado âmbar canônico "Data não confirmada".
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

const TITLE = 'Mais Aguardados'
// O <title> diz o que a pagina tem; o H1 e a trilha continuam "Mais Aguardados"
// (ver a nota gemea em /pt/filmes/).
const META_TITLE = 'Mais aguardados: próximas estreias de filmes e séries'
// A descricao aparece no resultado da busca E abaixo do H1. Reescrita em
// 22/09/2026: a anterior tinha menos de 100 caracteres e prometia "paginas
// editoriais" que a ficha de catalogo nao e; esta diz o que a listagem entrega.
const DESCRIPTION =
  'Próximas estreias de filmes, séries, temporadas e episódios, com as datas de lançamento já confirmadas no catálogo da Cinerie.'

export async function generateMetadata(): Promise<Metadata> {
  const data = await loadAnticipated()
  return {
    title: META_TITLE,
    description: DESCRIPTION,
    // A MESMA regra decide se o hub entra no sitemap (`anticipatedIndexable`).
    robots: publicRobots(anticipatedIndexable(data)),
    alternates: { canonical: canonicalPublicUrl(ANTICIPATED_PATH) },
    ...socialMetadata({
      type: 'website',
      title: META_TITLE,
      description: DESCRIPTION,
      canonicalUrl: canonicalPublicUrl(ANTICIPATED_PATH),
    }),
  }
}

export default async function AnticipatedPage() {
  const { cards, total } = await loadAnticipated()
  const canonicalUrl = canonicalPublicUrl(ANTICIPATED_PATH)

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Início', item: `${SITE_URL}${HOME_PATH}` },
      { '@type': 'ListItem', position: 2, name: TITLE, item: canonicalUrl },
    ],
  }
  const collectionJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: TITLE,
    url: canonicalUrl,
    description: DESCRIPTION,
    inLanguage: 'pt-BR',
    isPartOf: { '@id': websiteId(SITE_URL) },
  }

  return (
    <main data-vertical="anticipated">
      <div className="container" style={{ paddingTop: 36 }}>
        <nav aria-label="Trilha de navegação" className="breadcrumb">
          <ol>
            <li>
              <a href={HOME_PATH}>Início</a>
            </li>
            <li aria-current="page">{TITLE}</li>
          </ol>
        </nav>

        {total > 0 ? (
          <AnticipatedGrid cards={cards} total={total} />
        ) : (
          <>
            <h1 className="ant-title">{TITLE}</h1>
            <EmptyState title="Nenhuma estreia futura confirmada no catálogo.">
              <p>Quando houver datas de lançamento confirmadas, elas aparecem aqui.</p>
            </EmptyState>
          </>
        )}
      </div>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(collectionJsonLd) }}
      />
    </main>
  )
}
