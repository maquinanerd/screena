/**
 * sitemap-response.test.ts — "nao existe" e "agora nao da" nao podem ter o mesmo
 * status.
 *
 * O DEFEITO (diagnostico de 23/12/2026): banco lento num arquivo do sitemap virava
 * 404, e no indice virava 200 com lista vazia. As duas respostas dizem ao Google
 * que os enderecos deixaram de existir.
 */

import { describe, expect, it } from 'vitest'

import { sitemapResponse } from '../../apps/web/src/lib/sitemap-response'

const XML = { xml: '<urlset/>', contentType: 'application/xml; charset=utf-8' }

describe('sitemapResponse', () => {
  it('(1) o arquivo nao existe: 404', () => {
    expect(sitemapResponse(null).status).toBe(404)
  })

  it('(2) banco fora ou contagem em andamento: 503, volte depois, e nada fica na borda', () => {
    const response = sitemapResponse({ ...XML, unavailable: true, degraded: true })
    expect(response.status).toBe(503)
    expect(response.headers['retry-after']).toMatch(/^[1-9]\d*$/)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.body).not.toContain('<urlset')
  })

  it('(3) lista completa: 200, com a borda guardando', () => {
    const response = sitemapResponse(XML)
    expect(response.status).toBe(200)
    expect(response.body).toBe(XML.xml)
    expect(response.headers['content-type']).toBe(XML.contentType)
    expect(response.headers['cache-control']).toContain('s-maxage=900')
  })

  it('(4) lista sem um tipo que falhou: 200 para quem pediu, nunca na borda', () => {
    const response = sitemapResponse({ ...XML, degraded: true })
    expect(response.status).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
  })
})
