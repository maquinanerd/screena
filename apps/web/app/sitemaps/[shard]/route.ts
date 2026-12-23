/**
 * /sitemaps/{id}.xml — Shard de sitemap por (idioma, tipo, pagina) (Fase 3, §11).
 *
 * Route handler (Node runtime) que serve um `<urlset>` de um shard identificado
 * por `sitemap-{language}-{type}-{page}.xml`. A lista e coerente com o meta
 * robots das paginas (mesma fonte que o index). Zero API externa; so PostgreSQL
 * local. Shard inexistente -> 404.
 */

import { sitemapResponse } from "../../../src/lib/sitemap-response";
import { getSitemapShardXml } from "../../../src/server/seo/sitemap-index";

export const dynamic = "force-dynamic";

interface ShardRouteContext {
  params: Promise<{ shard: string }>;
}

export async function GET(
  _request: Request,
  context: ShardRouteContext,
): Promise<Response> {
  const { shard } = await context.params;
  const { status, body, headers } = sitemapResponse(await getSitemapShardXml(shard));
  return new Response(body, { status, headers });
}
