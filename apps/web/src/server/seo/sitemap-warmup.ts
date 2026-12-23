/**
 * sitemap-warmup.ts — depois que o servidor sobe, deixa prontas as contagens do
 * sitemap e as listagens que o arquivo estatico consulta.
 *
 * POR QUE (medido em producao em 23/12/2026). As duas memorias vivem no processo e
 * zeram a cada deploy. A primeira visita pagava a conta inteira: `/sitemap.xml`
 * nao respondia em 100 s e `/pt/pessoas/` levava 38 s. O primeiro visitante depois
 * de um deploy costuma ser um rastreador, e ele nao tenta de novo tao cedo.
 *
 * O QUE NAO FAZ: nao atrasa a subida (ninguem espera), nao chama rede (so
 * PostgreSQL local, invariantes 3 e 4) e nao roda no build. As contagens passam
 * pelas mesmas filas das visitas, entao uma visita durante o aquecimento espera a
 * contagem que ja esta rodando, e nao dispara outra.
 *
 * `CINERIE_SITEMAP_WARMUP=off` desliga. O validador que mede linha lida por
 * requisicao usa isso, para o aquecimento nao entrar na conta dele.
 */

import { isSurfaceCacheEnabled } from "../surface-cache";
import { defaultStaticHubDecisions, warmSitemapCounts } from "./sitemap-index";

/** Folga para o container responder ao health check antes de ocupar o banco. */
export const SITEMAP_WARMUP_DELAY_MS = 15_000;

/** Sem memoria de processo nao ha o que aquecer; sem banco, nem de onde. */
export function shouldWarmSitemap(env: NodeJS.ProcessEnv): boolean {
  if ((env.DATABASE_URL ?? "").trim() === "") return false;
  if (env.NEXT_PHASE === "phase-production-build") return false;
  if ((env.CINERIE_SITEMAP_WARMUP ?? "").trim().toLowerCase() === "off") return false;
  return isSurfaceCacheEnabled(env);
}

export interface SitemapWarmupDeps {
  readonly hubs: () => Promise<unknown>;
  readonly counts: () => Promise<unknown>;
}

/** As listagens primeiro (sao paginas de gente), as contagens depois. Nunca lanca. */
export async function runSitemapWarmup(
  deps: SitemapWarmupDeps = { hubs: defaultStaticHubDecisions, counts: warmSitemapCounts },
): Promise<void> {
  for (const [name, step] of [
    ["listagens", deps.hubs],
    ["contagens", deps.counts],
  ] as const) {
    try {
      await step();
    } catch (error) {
      console.error(`[sitemap] aquecimento das ${name} falhou; a proxima visita refaz:`, error);
    }
  }
}

/** Agenda o aquecimento. Quem chama (`register()`) roda uma vez por processo. Devolve se agendou. */
export function scheduleSitemapWarmup(env: NodeJS.ProcessEnv = process.env): boolean {
  if (!shouldWarmSitemap(env)) return false;
  const timer = setTimeout(() => void runSitemapWarmup(), SITEMAP_WARMUP_DELAY_MS);
  // O relogio nao segura o processo: um `docker stop` antes dos 15 s encerra normal.
  timer.unref();
  return true;
}
