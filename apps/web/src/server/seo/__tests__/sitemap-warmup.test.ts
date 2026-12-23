/**
 * sitemap-warmup — o aquecimento da subida: quando roda, em que ordem, e que a
 * falha dele nunca derruba o servidor.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import { runSitemapWarmup, scheduleSitemapWarmup, shouldWarmSitemap } from "../sitemap-warmup";

const PRODUCAO: NodeJS.ProcessEnv = { NODE_ENV: "production", DATABASE_URL: "postgresql://x/y" };

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("shouldWarmSitemap", () => {
  it("em producao, com banco", () => {
    expect(shouldWarmSitemap(PRODUCAO)).toBe(true);
  });

  it.each([
    ["sem banco", { ...PRODUCAO, DATABASE_URL: "" }],
    ["fora de producao", { ...PRODUCAO, NODE_ENV: "development" as const }],
    ["durante o build", { ...PRODUCAO, NEXT_PHASE: "phase-production-build" }],
    ["desligado pelo operador", { ...PRODUCAO, CINERIE_SITEMAP_WARMUP: " OFF " }],
    ["com a memoria do processo desligada", { ...PRODUCAO, CINERIE_SURFACE_CACHE: "off" }],
  ])("nao roda %s", (_caso, env) => {
    expect(shouldWarmSitemap(env)).toBe(false);
    expect(scheduleSitemapWarmup(env)).toBe(false);
  });
});

describe("runSitemapWarmup", () => {
  it("as listagens, que sao paginas de gente, antes das contagens", async () => {
    const ordem: string[] = [];
    await runSitemapWarmup({
      hubs: async () => void ordem.push("listagens"),
      counts: async () => void ordem.push("contagens"),
    });
    expect(ordem).toEqual(["listagens", "contagens"]);
  });

  it("a falha de uma parte e registrada, nao sobe, e a outra roda", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const counts = vi.fn(async () => undefined);
    await expect(
      runSitemapWarmup({ hubs: () => Promise.reject(new Error("banco fora")), counts }),
    ).resolves.toBeUndefined();
    expect(counts).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledTimes(1);
  });
});
