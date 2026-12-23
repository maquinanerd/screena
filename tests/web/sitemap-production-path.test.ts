/**
 * O sitemap pelo caminho de PRODUCAO: com o cliente do servidor, as filas, a janela
 * e o prazo ligados.
 *
 * Os outros testes do sitemap injetam o cliente, e cliente injetado conta sempre,
 * direto. Com isso, tirar as filas, voltar ao laco em sequencia ou deixar de ligar a
 * janela passava verde (achado da revisao de 23/12/2026). Aqui o banco e falso, mas
 * o relogio, as filas e as memorias sao os de verdade.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const banco = vi.hoisted(() => ({
  responder: (_sql: string, _values: readonly unknown[]): Promise<unknown[]> => Promise.resolve([]),
  consultas: [] as string[],
  tetos: [] as string[],
}));

vi.mock("@screena/db/server", () => {
  const $queryRaw = (strings: TemplateStringsArray, ...values: unknown[]) => {
    const sql = strings.join(" ? ");
    if (sql.includes("statement_timeout")) {
      banco.tetos.push(String(values[0]));
      return Promise.resolve([]);
    }
    banco.consultas.push(sql);
    return banco.responder(sql, values);
  };
  const cliente = {
    $queryRaw,
    $queryRawUnsafe: () => Promise.reject(new Error("galeria esta fora do sitemap")),
    $transaction: (run: (tx: unknown) => Promise<unknown>) => run({ $queryRaw }),
  };
  return { getPrismaClient: () => cliente };
});

import {
  getSitemapIndexXml,
  getSitemapShardXml,
  resetSitemapCountsGuard,
} from "../../apps/web/src/server/seo/sitemap-index";

const MINUTO = 60_000;
const LIMITE = 3;

type Tipo = "movies" | "series" | "people" | "news" | "seasons" | "episodes";

function tipoDe(sql: string): Tipo {
  if (sql.includes("FROM article_translations at JOIN")) return "news";
  if (sql.includes("FROM seasons se")) return "seasons";
  if (sql.includes("FROM episodes e")) return "episodes";
  if (sql.includes("JOIN people p ON p.id = s.entity_id")) return "people";
  if (sql.includes("JOIN movies m ON m.id = s.entity_id")) return "movies";
  if (sql.includes("JOIN tv_shows t ON t.id = s.entity_id")) return "series";
  throw new Error(`consulta nao reconhecida: ${sql.slice(0, 80)}`);
}

const ehContagem = (sql: string): boolean => sql.includes("COUNT(*)::int AS n");
const contagensDe = (tipo: Tipo): number =>
  banco.consultas.filter((sql) => ehContagem(sql) && tipoDe(sql) === tipo).length;

/** Um banco com os ids dados por tipo, que responde contagem, cortes e pagina. */
function bancoCom(
  ids: Record<Tipo, number[]>,
  atraso: (tipo: Tipo) => Promise<void> = () => Promise.resolve(),
) {
  return async (sql: string, values: readonly unknown[]): Promise<unknown[]> => {
    if (sql.includes("AS t(entity_type)")) return [];
    const tipo = tipoDe(sql);
    if (ehContagem(sql)) {
      await atraso(tipo);
      const todos = [...ids[tipo]].sort((a, b) => a - b);
      const cuts = todos.filter((_, i) => (i + 1) % LIMITE === 0).map(BigInt);
      return [{ n: todos.length, maxmod: null, cuts }];
    }
    const [depois = 0n, ate = 0n] = values.filter((v) => typeof v === "bigint") as bigint[];
    const numeros = values.filter((v) => typeof v === "number") as number[];
    const pular = numeros.at(-1) ?? 0;
    const levar = numeros.at(-2) ?? 0;
    return [...ids[tipo]]
      .sort((a, b) => a - b)
      .filter((id) => BigInt(id) > depois && BigInt(id) <= ate)
      .slice(pular, pular + levar)
      .map((id) => ({ slug: `item-${id}`, series_slug: `item-${id}`, season_number: 1, episode_number: 1, lastmod: null }));
  };
}

const UM_DE_CADA = (): Record<Tipo, number[]> => ({
  movies: [1],
  series: [1],
  people: [1],
  news: [1],
  seasons: [1],
  episodes: [1],
});

const locs = (xml: string): string[] => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1] ?? "");

describe("sitemap pelo caminho de producao", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CINERIE_SURFACE_CACHE", "");
    vi.useFakeTimers();
    banco.consultas.length = 0;
    banco.tetos.length = 0;
    resetSitemapCountsGuard();
    for (const metodo of ["log", "info", "warn", "error"] as const) {
      vi.spyOn(console, metodo).mockImplementation(() => {});
    }
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("pessoas, temporadas e episodios que nao terminam: 503 em 20 s no TOTAL, e filmes respondem", async () => {
    banco.responder = bancoCom(UM_DE_CADA(), (tipo) =>
      ["people", "seasons", "episodes"].includes(tipo) ? new Promise(() => {}) : Promise.resolve(),
    );
    let index: Awaited<ReturnType<typeof getSitemapIndexXml>> | undefined;
    void getSitemapIndexXml({ limit: LIMITE }).then((r) => (index = r));
    await vi.advanceTimersByTimeAsync(19_000);
    expect(index).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(index?.unavailable).toBe(true);

    // Uma contagem cara por vez: as outras duas esperam a vez, sem tocar no banco.
    expect(contagensDe("people") + contagensDe("seasons") + contagensDe("episodes")).toBe(1);
    // A fila cara nao segura a leve.
    expect(contagensDe("movies") + contagensDe("series") + contagensDe("news")).toBe(3);
    const noticias = await getSitemapShardXml("sitemap-pt-BR-news-1.xml", { limit: LIMITE });
    expect(locs(noticias?.xml ?? "")).toHaveLength(1);
  });

  it("a segunda visita nao conta de novo dentro de meia hora, e depois dela recarrega atras", async () => {
    const ids = UM_DE_CADA();
    banco.responder = bancoCom(ids);
    await getSitemapIndexXml({ limit: LIMITE });
    expect(contagensDe("people")).toBe(1);
    vi.advanceTimersByTime(29 * MINUTO);
    await getSitemapIndexXml({ limit: LIMITE });
    expect(contagensDe("people")).toBe(1);
    vi.advanceTimersByTime(2 * MINUTO);
    const naHora = await getSitemapIndexXml({ limit: LIMITE });
    expect(naHora.unavailable).toBeUndefined();
    await vi.advanceTimersByTimeAsync(0);
    expect(contagensDe("people")).toBe(2);
  });

  it("decisoes novas de um tipo ainda desarmado nao jogam fora as contagens", async () => {
    const responder = bancoCom(UM_DE_CADA());
    let decisoes = 10;
    banco.responder = (sql, values) =>
      sql.includes("AS t(entity_type)")
        ? Promise.resolve([{ entity_type: "season", n: (decisoes += 1) }])
        : responder(sql, values);
    await getSitemapIndexXml({ limit: LIMITE });
    await getSitemapIndexXml({ limit: LIMITE });
    expect(contagensDe("people")).toBe(1);
  });

  it("contagem que estoura o tempo do banco tira SO aquele tipo, e nao o index inteiro", async () => {
    banco.responder = bancoCom(UM_DE_CADA(), (tipo) =>
      tipo === "people"
        ? new Promise((_, recusar) => setTimeout(() => recusar(new Error("statement timeout")), 10 * MINUTO))
        : Promise.resolve(),
    );
    const primeira = getSitemapIndexXml({ limit: LIMITE });
    await vi.advanceTimersByTimeAsync(20_000);
    expect((await primeira).unavailable).toBe(true);
    await vi.advanceTimersByTimeAsync(10 * MINUTO);

    const depois = await getSitemapIndexXml({ limit: LIMITE });
    expect(depois.unavailable).toBeUndefined();
    expect(depois.degraded).toBe(true);
    expect(depois.xml).toContain("-movies-1.xml");
    expect(depois.xml).toContain("-episodes-1.xml");
    expect(depois.xml).not.toContain("-people-");
  });

  it("ficha que entra no meio de um arquivo cheio depois da contagem nao tira nenhuma outra", async () => {
    const ids = { ...UM_DE_CADA(), people: [10, 20, 30, 40, 50, 60, 70] };
    banco.responder = bancoCom(ids);
    await getSitemapIndexXml({ limit: LIMITE });
    // A contagem guardada diz: arquivos ate 30, ate 60 e o resto.
    ids.people = [5, 10, 15, 20, 30, 40, 50, 55, 60, 70, 80];
    const urls: string[] = [];
    for (const pagina of [1, 2, 3]) {
      const arquivo = await getSitemapShardXml(`sitemap-pt-BR-people-${pagina}.xml`, { limit: LIMITE });
      urls.push(...locs(arquivo?.xml ?? ""));
    }
    expect(contagensDe("people")).toBe(1); // a mesma contagem do index
    expect(urls.map((url) => Number(/item-(\d+)/.exec(url)?.[1]))).toEqual(ids.people);
  });

  it("toda contagem e toda pagina vao ao banco com teto de tempo", async () => {
    banco.responder = bancoCom(UM_DE_CADA());
    await getSitemapIndexXml({ limit: LIMITE });
    expect(banco.tetos).toEqual(Array(6).fill(String(10 * MINUTO)));
    await getSitemapShardXml("sitemap-pt-BR-people-1.xml", { limit: LIMITE });
    expect(banco.tetos.at(-1)).toBe("90000");
  });

  it("arquivo estatico: listagem que demora vira 503 no prazo, e nao espera sem fim", async () => {
    banco.responder = bancoCom(UM_DE_CADA());
    const arquivo = getSitemapShardXml("sitemap-pt-BR-static-1.xml", {
      limit: LIMITE,
      staticHubDecisions: () => new Promise(() => {}),
    });
    await vi.advanceTimersByTimeAsync(20_000);
    expect((await arquivo)?.unavailable).toBe(true);
  });
});
