/**
 * surface-cache.ts — o resultado PRONTO de um loader de catalogo, guardado entre
 * requisicoes, na memoria do processo.
 *
 * ============================================================================
 * POR QUE EXISTE (medido em producao em 14/12/2026)
 * ============================================================================
 * A home e as listagens sao dinamicas por limite do BUILD (motivo (c) de
 * `route-cache-policy.ts`): cada visita refaz todas as consultas. Em producao, com
 * o banco ocupado, isso deu 5,9 s, 15 s e 45 s na home, 5 a 11 s em `/pt/series/`
 * e 3 a 17 s em `/pt/pessoas/` — enquanto as paginas sem banco respondem em
 * 0,3 a 0,5 s. No Search Console, as paginas rapidas estavam rastreadas e
 * `/pt/series/`, `/pt/noticias/` e `/pt/pessoas/` nunca tinham sido.
 *
 * Seis paginas ja diziam, em comentario, que "o snapshot desta superficie e
 * memoizado entre requisicoes por `src/server/surface-cache.ts`" — e o arquivo
 * nunca tinha sido escrito. Este e ele.
 *
 * ============================================================================
 * COMO FUNCIONA
 * ============================================================================
 *  - resultado NOVO (idade < `freshMs`): devolvido na hora, sem banco;
 *  - resultado VELHO (idade < `staleMs`): devolvido na hora, e UMA recarga roda em
 *    segundo plano — o visitante nao espera por ela;
 *  - sem resultado, ou velho demais: espera a carga;
 *  - cargas simultaneas da mesma chave sao a MESMA carga (nunca se empilham);
 *  - carga que falha: com resultado anterior, ele continua valendo e a falha vai
 *    para o log; sem resultado anterior, o erro sobe como sempre subiu.
 *
 * ============================================================================
 * O QUE NUNCA PODE ENTRAR AQUI
 * ============================================================================
 * 1. NOTICIA (`getNewsIndexData`, `getHomeEditorialHighlights`, autores). A
 *    despublicacao de emergencia depende de leitura por requisicao: materia
 *    retirada tem de sumir na visita seguinte, e nao quando uma copia expirar.
 * 2. Qualquer coisa que dependa de QUEM visita. O guardado e de todos.
 * As duas sao travadas por `tests/web/surface-cache.test.ts`.
 *
 * SO LIGA EM PRODUCAO (`NODE_ENV=production`): em desenvolvimento e em teste o
 * loader roda sempre, para que mudar o banco mude a tela. `CINERIE_SURFACE_CACHE=off`
 * (runtime, nunca build-arg) desliga em producao tambem — e o que os validadores
 * que semeiam o banco entre duas visitas usam.
 *
 * O objeto guardado e compartilhado entre requisicoes: quem o recebe le, nunca
 * altera.
 */

/** Por quanto tempo um resultado serve sem recarga, e ate quando serve enquanto recarrega. */
export interface SurfacePolicy {
  readonly freshMs: number;
  readonly staleMs: number;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/**
 * Vitrines que falam de HOJE (hero, faixa de novidades, ranking, "em breve", onde
 * assistir). O teto de uma hora e a janela que as fichas ja usam
 * (`CATALOG_SURFACE_REVALIDATE_SECONDS`): passada ela, a visita espera a carga em
 * vez de anunciar como "hoje" a estreia de ontem.
 */
export const LIVE_SURFACE: SurfacePolicy = { freshMs: 5 * MINUTE_MS, staleMs: HOUR_MS };

/**
 * Listagens que mudam em ciclos de horas ou dias (filmes, series, pessoas). Um dia
 * de teto: uma listagem pouco visitada nao pode cobrar segundos do rastreador so
 * porque ninguem passou por ela na ultima hora.
 */
export const LISTING_SURFACE: SurfacePolicy = { freshMs: 10 * MINUTE_MS, staleMs: 24 * HOUR_MS };

export interface SurfaceCacheOptions {
  /** Relogio injetavel (testes). */
  readonly now?: () => number;
  /** Uma recarga em segundo plano falhou; o resultado anterior segue valendo. */
  readonly onRefreshError?: (key: string, error: unknown) => void;
}

export interface SurfaceCache {
  read<T>(key: string, policy: SurfacePolicy, load: () => Promise<T>): Promise<T>;
  clear(): void;
}

interface Entry {
  readonly value: unknown;
  readonly storedAt: number;
}

export function createSurfaceCache(options: SurfaceCacheOptions = {}): SurfaceCache {
  const now = options.now ?? Date.now;
  const onRefreshError = options.onRefreshError ?? (() => undefined);
  const entries = new Map<string, Entry>();
  const inFlight = new Map<string, Promise<unknown>>();

  function refresh(key: string, load: () => Promise<unknown>): Promise<unknown> {
    const running = inFlight.get(key);
    if (running !== undefined) return running;
    const loading = (async () => {
      try {
        const value = await load();
        entries.set(key, { value, storedAt: now() });
        return value;
      } finally {
        inFlight.delete(key);
      }
    })();
    inFlight.set(key, loading);
    return loading;
  }

  return {
    async read<T>(key: string, policy: SurfacePolicy, load: () => Promise<T>): Promise<T> {
      const entry = entries.get(key);
      const age = entry === undefined ? Number.POSITIVE_INFINITY : now() - entry.storedAt;
      if (entry !== undefined && age < policy.freshMs) return entry.value as T;

      const loading = refresh(key, load) as Promise<T>;
      if (entry !== undefined && age < policy.staleMs) {
        // Ninguem espera esta promessa: sem o `catch`, a falha dela derrubaria o
        // processo como rejeicao nao tratada.
        loading.catch((error: unknown) => onRefreshError(key, error));
        return entry.value as T;
      }
      return loading;
    },
    clear() {
      entries.clear();
      inFlight.clear();
    },
  };
}

/**
 * UMA memoria por processo. No `globalThis` porque o build do Next pode dar a cada
 * rota a sua copia do modulo, e "filmes em alta" e o mesmo dado na home, em
 * `/pt/filmes/` e em `/pt/series/`.
 */
const GLOBAL_KEY = Symbol.for("cinerie.surface-cache");

function processCache(): SurfaceCache {
  const holder = globalThis as unknown as Record<symbol, SurfaceCache | undefined>;
  const existing = holder[GLOBAL_KEY];
  if (existing !== undefined) return existing;
  const created = createSurfaceCache({
    onRefreshError: (key, error) => {
      console.error(
        `[surface-cache] a recarga de ${key} falhou; segue valendo o resultado anterior:`,
        error,
      );
    },
  });
  holder[GLOBAL_KEY] = created;
  return created;
}

export function isSurfaceCacheEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NODE_ENV !== "production") return false;
  return (env.CINERIE_SURFACE_CACHE ?? "").trim().toLowerCase() !== "off";
}

/**
 * O resultado de `load` para esta superficie, novo ou guardado. A `key` identifica
 * o loader E os argumentos dele: `ticker:movies` e `ticker:series` sao dados
 * diferentes.
 */
export function surfaceSnapshot<T>(
  key: string,
  policy: SurfacePolicy,
  load: () => Promise<T>,
): Promise<T> {
  if (!isSurfaceCacheEnabled()) return load();
  return processCache().read(key, policy, load);
}
