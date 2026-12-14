/**
 * hub-snapshots.ts — os tres hubs lidos por DOIS lugares: a propria pagina e o
 * shard estatico do sitemap (`defaultStaticHubDecisions`).
 *
 * Os dois leem o MESMO resultado guardado, com a mesma chave, entao a resposta
 * "este hub indexa?" nao pode divergir entre o `<meta robots>` e o sitemap.
 * O mecanismo e as regras do que nunca entra nele estao em `surface-cache.ts`.
 */

import { getAnticipatedData } from "./anticipated";
import { getPersonIndexData } from "./entity-indexes";
import { LISTING_SURFACE, LIVE_SURFACE, surfaceSnapshot } from "./surface-cache";
import { getWatchBrowseData } from "./watch-browse";

/** `/pt/pessoas/`. */
export const loadPersonIndex = () =>
  surfaceSnapshot("person-index", LISTING_SURFACE, () => getPersonIndexData());

/** `/pt/onde-assistir/`. */
export const loadWatchBrowse = () =>
  surfaceSnapshot("watch-browse", LIVE_SURFACE, () => getWatchBrowseData());

/** `/pt/em-breve/`. */
export const loadAnticipated = () =>
  surfaceSnapshot("anticipated", LIVE_SURFACE, () => getAnticipatedData());
