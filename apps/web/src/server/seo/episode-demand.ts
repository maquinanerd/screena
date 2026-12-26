/**
 * episode-demand.ts — a serie dona tem PROCURA para levar os episodios ao indice?
 *
 * A regra pura e `hasEpisodeDemand` (`@screena/seo`), com os numeros de
 * `packages/config/src/episode-gate.ts`. Este modulo so le o fato que falta (a
 * origem brasileira) da MESMA tabela que o SQL do sitemap le.
 *
 * CHAVE DE EMERGENCIA: com `CINERIE_EPISODE_GATE=off` nada e consultado e o portao
 * passa. Lida a cada chamada (runtime), nunca no import.
 *
 * Invariantes 3 e 4: le so PostgreSQL local. Falha de banco LANCA (5xx) — nunca
 * vira "fora do indice" em silencio.
 */

import { getPrismaClient } from "@screena/db/server";
import { EPISODE_GATE_HOME_COUNTRY, isEpisodeGateEnabled } from "@screena/config";
import { hasEpisodeDemand } from "@screena/seo";

type PrismaClient = ReturnType<typeof getPrismaClient>;

export interface EpisodeDemandSubject {
  readonly seriesId: bigint;
  /** `tv_shows.vote_count_tmdb` — o chamador ja leu a linha da serie. */
  readonly voteCount: number | null;
}

export async function readEpisodeDemand(
  prisma: PrismaClient,
  subject: EpisodeDemandSubject,
): Promise<boolean> {
  if (!isEpisodeGateEnabled()) return true;

  const { voteCount } = subject;
  // A origem so muda o resultado ENTRE os dois cortes: fora dali, a resposta e a
  // mesma com e sem ela, e a consulta seria uma ida ao banco a toa.
  const comoEstrangeira = hasEpisodeDemand({ voteCount, isHomeSeries: false });
  const comoBrasileira = hasEpisodeDemand({ voteCount, isHomeSeries: true });
  if (comoEstrangeira === comoBrasileira) return comoEstrangeira;

  const origin = await prisma.tvShowOriginCountry.findFirst({
    where: { tvShowId: subject.seriesId, countryCode: EPISODE_GATE_HOME_COUNTRY },
    select: { countryCode: true },
  });
  return hasEpisodeDemand({ voteCount, isHomeSeries: origin !== null });
}
