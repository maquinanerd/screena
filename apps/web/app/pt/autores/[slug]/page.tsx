import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Fragment } from 'react'

import { buildMetaDescription, profilePersonId, serializeJsonLd, websiteId } from '@screena/seo'

import { InstitutionalPage } from '../../../_components/institutional-page'
import {
  authorPageHref,
  authorPageNumbers,
  describeAuthorProfile,
  parseAuthorPage,
  type AuthorProfileView,
} from '../../../../src/lib/author-presenter'
import { trailBreadcrumbJsonLd, type TrailStep } from '../../../../src/lib/institutional-trail'
import { AUTHORS_INDEX_PATH } from '../../../../src/lib/routes'
import { SITE_URL, canonicalPublicUrl, publicRobots } from '../../../../src/lib/site'
import { socialMetadata } from '../../../../src/lib/social-metadata'
import { getAuthorProfile } from '../../../../src/server/news-pages'
import '../../../_components/legal.css'

/**
 * Página de autor — o nome que assina e as matérias no ar com essa assinatura.
 *
 * Sem biografia, foto, cargo ou credencial: o banco público não guarda nada disso,
 * e a página não inventa (ver `src/lib/author-presenter.ts`). O que ela prova é
 * verificável na própria página — cada matéria listada leva à matéria.
 *
 * O `Person` do JSON-LD usa o MESMO `@id` que o `author` de cada matéria
 * (`profilePersonId`): é assim que o buscador liga a assinatura a esta página.
 *
 * Slug que não corresponde a um autor com matéria no ar dá 404, e página acima da
 * última também. `force-dynamic` pelo motivo de `/pt/autores/`: despublicação de
 * emergência.
 *
 * Cem matérias por página (`?pagina=2` em diante). As numeradas são caminho para as
 * matérias antigas, não resultado de busca: `noindex, follow`, canonical na página do
 * autor sem o parâmetro (a regra de `/pt/explorar/?q=`) e fora do sitemap.
 */
export const dynamic = 'force-dynamic'

interface AuthorPageProps {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ pagina?: string | string[] }>
}

async function loadAuthor({ params, searchParams }: AuthorPageProps): Promise<AuthorProfileView | null> {
  const [{ slug }, { pagina }] = await Promise.all([params, searchParams])
  const page = parseAuthorPage(pagina)
  return page === null ? null : getAuthorProfile(slug, page)
}

function metaTitleOf(author: AuthorProfileView): string {
  const title = `${author.name}: matérias na Cinerie`
  return author.page === 1 ? title : `${title}, página ${author.page}`
}

export async function generateMetadata(props: AuthorPageProps): Promise<Metadata> {
  const author = await loadAuthor(props)
  if (author === null) {
    return { title: 'Autor não encontrado', robots: { index: false, follow: false } }
  }

  const canonicalUrl = canonicalPublicUrl(author.href)
  const title = metaTitleOf(author)
  const description = buildMetaDescription(describeAuthorProfile(author))
  return {
    // `absolute`: o título já traz a marca ("…: matérias na Cinerie"). Pelo
    // template do layout (`%s | Cinerie`) a aba saía "… na Cinerie | Cinerie".
    title: { absolute: title },
    description,
    robots: author.page === 1 ? publicRobots(true) : { index: false, follow: true },
    alternates: { canonical: canonicalUrl },
    ...socialMetadata({ type: 'profile', title, description, canonicalUrl }),
  }
}

export default async function AuthorPage(props: AuthorPageProps) {
  const author = await loadAuthor(props)
  if (author === null) notFound()

  const canonicalUrl = canonicalPublicUrl(author.href)
  const trail: readonly TrailStep[] = [
    { label: 'Autores', href: AUTHORS_INDEX_PATH },
    { label: author.name, href: null },
  ]

  const profileJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    url: canonicalUrl,
    name: metaTitleOf(author),
    inLanguage: 'pt-BR',
    isPartOf: { '@id': websiteId(SITE_URL) },
    mainEntity: {
      '@type': 'Person',
      ...(canonicalUrl === null ? {} : { '@id': profilePersonId(canonicalUrl), url: canonicalUrl }),
      name: author.name,
    },
  }

  return (
    <>
      <InstitutionalPage lede={describeAuthorProfile(author)} title={author.name} trail={trail}>
        <h2>Matérias</h2>
        <ul>
          {author.articles.map((article) => (
            <li key={article.href}>
              <a href={article.href}>{article.title}</a>
              {article.dateLabel !== null ? (
                <>
                  {' — '}
                  {article.dateIso !== null ? (
                    <time dateTime={article.dateIso}>{article.dateLabel}</time>
                  ) : (
                    article.dateLabel
                  )}
                </>
              ) : null}
            </li>
          ))}
        </ul>
        {author.pageCount > 1 ? (
          <nav aria-label="Páginas de matérias">
            <p>
              Página {author.page} de {author.pageCount}
              {authorPageNumbers(author.page, author.pageCount).map((page) => (
                <Fragment key={page}>
                  {' · '}
                  {page === author.page ? (
                    <span aria-current="page">{page}</span>
                  ) : (
                    <a href={authorPageHref(author.href, page)}>{page}</a>
                  )}
                </Fragment>
              ))}
            </p>
          </nav>
        ) : null}
      </InstitutionalPage>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(profileJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(trailBreadcrumbJsonLd(trail, SITE_URL, canonicalUrl)),
        }}
      />
    </>
  )
}
