/**
 * episode-demand.test.ts — a procura da serie dona, do lado da PAGINA.
 *
 * Le a origem so quando ela decide: entre os dois cortes. Desligado pela chave de
 * emergencia, passa sem consultar nada. A paridade com o SQL do sitemap esta em
 * `validate:season-episode-routes`.
 */

import {
  EPISODE_GATE_ENV_VAR,
  EPISODE_GATE_MIN_HOME_SERIES_VOTES,
  EPISODE_GATE_MIN_SERIES_VOTES,
} from "@screena/config";
import { afterEach, describe, expect, it, vi } from "vitest";

import { readEpisodeDemand } from "../../apps/web/src/server/seo/episode-demand";

function fakePrisma(brasileira: boolean) {
  const findFirst = vi.fn(async (_args: unknown) => (brasileira ? { countryCode: "BR" } : null));
  return { prisma: { tvShowOriginCountry: { findFirst } } as never, findFirst };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("readEpisodeDemand", () => {
  it("(1) no corte geral passa sem consultar a origem", async () => {
    const { prisma, findFirst } = fakePrisma(false);
    const subject = { seriesId: 9n, voteCount: EPISODE_GATE_MIN_SERIES_VOTES };
    expect(await readEpisodeDemand(prisma, subject)).toBe(true);
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("(2) abaixo do corte brasileiro reprova sem consultar a origem", async () => {
    const { prisma, findFirst } = fakePrisma(true);
    const abaixo = EPISODE_GATE_MIN_HOME_SERIES_VOTES - 1;
    expect(await readEpisodeDemand(prisma, { seriesId: 9n, voteCount: abaixo })).toBe(false);
    expect(await readEpisodeDemand(prisma, { seriesId: 9n, voteCount: null })).toBe(false);
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("(3) entre os dois cortes, a origem brasileira decide", async () => {
    const entre = { seriesId: 9n, voteCount: EPISODE_GATE_MIN_HOME_SERIES_VOTES };
    const br = fakePrisma(true);
    expect(await readEpisodeDemand(br.prisma, entre)).toBe(true);
    expect(br.findFirst).toHaveBeenCalledWith({
      where: { tvShowId: 9n, countryCode: "BR" },
      select: { countryCode: true },
    });
    expect(await readEpisodeDemand(fakePrisma(false).prisma, entre)).toBe(false);
  });

  it("(4) `off` passa sem consultar o banco", async () => {
    vi.stubEnv(EPISODE_GATE_ENV_VAR, "off");
    const { prisma, findFirst } = fakePrisma(false);
    expect(await readEpisodeDemand(prisma, { seriesId: 9n, voteCount: 0 })).toBe(true);
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("(5) falha de banco LANCA, nunca vira `fora do indice`", async () => {
    const prisma = {
      tvShowOriginCountry: { findFirst: async () => Promise.reject(new Error("banco fora")) },
    } as never;
    const entre = { seriesId: 9n, voteCount: EPISODE_GATE_MIN_HOME_SERIES_VOTES };
    await expect(readEpisodeDemand(prisma, entre)).rejects.toThrow("banco fora");
  });
});
