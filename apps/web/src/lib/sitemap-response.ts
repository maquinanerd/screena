/**
 * sitemap-response.ts — o desfecho do `/sitemap.xml` e dos `/sitemaps/{id}.xml`
 * vira status HTTP. PURO, para a regra ser provada sem banco.
 *
 *   - `null`          → 404. O arquivo nao existe: id invalido, ou pagina acima do
 *                       total. O buscador pode esquece-lo.
 *   - `unavailable`   → 503 com `Retry-After`. O arquivo existe, mas agora nao da
 *                       para monta-lo: banco fora, ou a contagem ainda nao terminou
 *                       e nao ha anterior. O buscador volta depois e mantem o que
 *                       ja leu.
 *   - o resto         → 200 com o XML.
 *
 * O DEFEITO (diagnostico de 23/12/2026). Falha de banco num arquivo respondia 404,
 * e no index respondia 200 com lista VAZIA: as duas dizem ao Google que os
 * enderecos sumiram. O `/news-sitemap.xml` ja fazia o certo
 * (`news-sitemap-response.ts`); aqui e a mesma regra.
 */

import { sitemapCacheControl } from "./sitemap-cache-control";

/** O que a montagem de um sitemap devolve; `null` = o arquivo nao existe. */
export interface SitemapOutcome {
  readonly xml: string;
  readonly contentType: string;
  readonly degraded?: boolean;
  readonly unavailable?: boolean;
}

export interface SitemapResponseInit {
  readonly status: number;
  readonly body: string;
  readonly headers: Record<string, string>;
}

const TEXT = "text/plain; charset=utf-8";

/** Quanto pedir para o buscador esperar: folga para a contagem mais lenta terminar. */
export const SITEMAP_RETRY_AFTER_SECONDS = 300;

export function sitemapResponse(outcome: SitemapOutcome | null): SitemapResponseInit {
  if (outcome === null) {
    return { status: 404, body: "Not Found", headers: { "content-type": TEXT } };
  }
  if (outcome.unavailable === true) {
    return {
      status: 503,
      body: "Sitemap indisponível no momento.\n",
      headers: {
        "content-type": TEXT,
        "cache-control": sitemapCacheControl("sitemap", true),
        "retry-after": String(SITEMAP_RETRY_AFTER_SECONDS),
      },
    };
  }
  return {
    status: 200,
    body: outcome.xml,
    headers: {
      "content-type": outcome.contentType,
      // A borda guarda por pouco tempo; resposta incompleta, nunca.
      "cache-control": sitemapCacheControl("sitemap", outcome.degraded),
    },
  };
}
