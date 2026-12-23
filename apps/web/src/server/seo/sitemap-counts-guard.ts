/**
 * sitemap-counts-guard — as contagens do sitemap index nunca se EMPILHAM e nunca
 * seguram a resposta alem de um prazo.
 *
 * ============================================================================
 * POR QUE (medido em producao em 28/09/2026)
 * ============================================================================
 * O `/sitemap.xml` conta, a cada pedido, todos os tipos publicados. A contagem de
 * pessoas levava MINUTOS (4 copias presas havia 16-24 min, todas esperando
 * disco). A Cloudflare desiste em 100 s e devolve 524 — e resposta 524 nao entra
 * no cache de borda. Entao cada novo pedido (Google, Bing, um curl) disparava mais
 * uma contagem de minutos no banco, que continuava rodando depois que o cliente ja
 * tinha ido embora. Um ciclo que se alimenta: quanto mais lento, mais copias;
 * quanto mais copias, mais lento — e a home disputando o mesmo disco.
 *
 * ============================================================================
 * O QUE ESTE GUARDA FAZ
 * ============================================================================
 * 1. SINGLE-FLIGHT: pedidos simultaneos com a mesma chave esperam a MESMA
 *    contagem. Nunca ha duas rodando para o mesmo idioma e cobertura.
 * 2. PRAZO: se ja existe um resultado anterior e a contagem nova passa do prazo,
 *    a resposta usa o anterior (e a contagem nova termina em segundo plano e
 *    substitui o anterior quando acabar). O index responde antes dos 100 s da
 *    borda, a borda o guarda, e os pedidos seguintes nem chegam ao banco.
 * 3. ERRO com resultado anterior: usa o anterior (e registra). Sem anterior, o
 *    erro sobe como sempre subiu.
 *
 * 4. JANELA (`window`, desde 23/12/2026): contagem mais nova que `freshMs` responde
 *    sem tocar no banco; ate `staleMs`, responde na hora com a anterior e recarrega
 *    em segundo plano. So existe em PRODUCAO (o mesmo interruptor da memoria das
 *    vitrines): o validador real de SEO semeia o banco entre duas chamadas do
 *    index e espera o numero novo, entao la a janela e zero e toda resposta conta.
 * 5. SEM ANTERIOR, o prazo tambem vale (desde 23/12/2026): em vez de pendurar a
 *    resposta ate a borda desistir, sobe {@link SitemapCountsPendingError} e a rota
 *    responde 503 com `Retry-After`. A contagem segue e serve o pedido seguinte.
 * 6. FILA (`serial`): as contagens de um mesmo guarda rodam uma de cada vez. Sem
 *    isso, a primeira visita ao index depois de um deploy poria pessoas,
 *    temporadas e episodios para disputar o mesmo disco ao mesmo tempo.
 * 7. FALHA LENTA (`slowFailureMs`): contagem que falha DEPOIS do prazo ja nao tem
 *    ninguem esperando por ela. O guarda a registra e a lembra: enquanto ela for
 *    recente, a resposta sai com o anterior ou com o ERRO dela, sem disparar outra
 *    contagem condenada; depois disso, a nova tentativa que passar do prazo tambem
 *    sobe o erro conhecido. Sem isto, cada visita recomecava do zero, dava sempre
 *    "ainda nao terminou" e o index inteiro ficava em 503 por causa de um tipo.
 *    Falha rapida (banco fora por um instante) nao entra aqui: a visita seguinte
 *    conta de novo.
 *
 * POR QUE 4 E 5 (medido em producao em 23/12/2026): tres pedidos seguidos ao
 * `/sitemap.xml` passaram dos 100 s da borda. O prazo era POR TIPO, e o index soma
 * seis tipos em sequencia: com tudo contado antes, ate 6 x 20 s; logo depois de um
 * deploy, sem limite nenhum.
 *
 * Resultado que o chamador declara nao guardavel (`isStorable`) nunca vira o
 * "anterior": uma contagem com tipo que falhou nao pode esconder o tipo por
 * muito tempo.
 */

/** Por quanto tempo uma contagem responde sozinha, e por quanto responde enquanto recarrega. */
export interface CountsWindow {
  readonly freshMs: number;
  readonly staleMs: number;
}

/** Janela zero: toda chamada conta de novo (testes, validadores, desenvolvimento). */
export const NO_COUNTS_WINDOW: CountsWindow = { freshMs: 0, staleMs: 0 };

/** A contagem passou do prazo e nao ha anterior: nao da para responder ainda. */
export class SitemapCountsPendingError extends Error {
  constructor(readonly key: string) {
    super(`contagem ${key} ainda em andamento, sem resultado anterior`);
    this.name = "SitemapCountsPendingError";
  }
}

/** Guarda de contagem por chave. */
export interface CountsGuard<T> {
  /**
   * A contagem da chave: guardada dentro da janela; senao, a fresca se chegar no
   * prazo; senao, a anterior; sem anterior, {@link SitemapCountsPendingError}.
   */
  get(key: string, load: () => Promise<T>): Promise<T>;
  /** Esquece anteriores e contagens em voo (so para teste/validador). */
  reset(): void;
}

export interface CountsGuardOptions<T> {
  /** Quanto esperar pela contagem nova antes de responder com o que houver. */
  readonly deadlineMs: number;
  /** A janela vigente, lida a cada chamada (default: nenhuma). */
  readonly window?: () => CountsWindow;
  /** Uma contagem por vez neste guarda (default: nao). */
  readonly serial?: boolean;
  /** Se o resultado pode virar o "anterior" (default: sempre). */
  readonly isStorable?: (value: T) => boolean;
  /** Por quanto tempo uma falha LENTA dispensa nova tentativa (default: zero). */
  readonly slowFailureMs?: number;
  /** Chamado em toda contagem que falha, com ou sem alguem esperando por ela. */
  readonly onFailure?: (event: { readonly key: string; readonly error: unknown }) => void;
  /** Chamado quando a resposta usa o anterior por prazo ou erro. */
  readonly onStale?: (event: { readonly key: string; readonly reason: "deadline" | "error"; readonly error?: unknown }) => void;
  /** Relogio injetavel (testes). */
  readonly now?: () => number;
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
}

/** Prazo do index: bem abaixo dos 100 s da borda, com folga para o resto da resposta. */
export const SITEMAP_COUNTS_DEADLINE_MS = 20_000;

interface StoredCount<T> {
  readonly value: T;
  readonly storedAt: number;
}

interface SlowFailure {
  readonly error: unknown;
  readonly failedAt: number;
}

export function createCountsGuard<T>(options: CountsGuardOptions<T>): CountsGuard<T> {
  const isStorable = options.isStorable ?? (() => true);
  const now = options.now ?? (() => Date.now());
  const windowOf = options.window ?? (() => NO_COUNTS_WINDOW);
  const setTimer = options.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  const previous = new Map<string, StoredCount<T>>();
  const inFlight = new Map<string, Promise<T>>();
  const slowFailures = new Map<string, SlowFailure>();
  const slowFailureMs = options.slowFailureMs ?? 0;
  let lane: Promise<unknown> = Promise.resolve();

  /** Na fila, a contagem so comeca quando a anterior termina, com sucesso ou nao. */
  function run(load: () => Promise<T>): Promise<T> {
    if (options.serial !== true) return load();
    const turn = lane.then(load, load);
    lane = turn.then(
      () => undefined,
      () => undefined,
    );
    return turn;
  }

  function start(key: string, load: () => Promise<T>): Promise<T> {
    const running = inFlight.get(key);
    if (running !== undefined) return running;
    // Do inicio da CONTAGEM, e nao do pedido: esperar a vez na fila nao a torna lenta.
    let startedAt = now();
    const fresh = (async () => {
      try {
        const value = await run(() => {
          startedAt = now();
          return load();
        });
        if (isStorable(value)) previous.set(key, { value, storedAt: now() });
        slowFailures.delete(key);
        return value;
      } catch (error) {
        const failedAt = now();
        if (failedAt - startedAt >= options.deadlineMs) slowFailures.set(key, { error, failedAt });
        options.onFailure?.({ key, error });
        throw error;
      } finally {
        inFlight.delete(key);
      }
    })();
    inFlight.set(key, fresh);
    return fresh;
  }

  return {
    async get(key, load) {
      const before = previous.get(key);
      const { freshMs, staleMs } = windowOf();
      const age = before === undefined ? Number.POSITIVE_INFINITY : now() - before.storedAt;
      if (before !== undefined && age < freshMs) return before.value;

      const failure = slowFailures.get(key);
      if (failure !== undefined && !inFlight.has(key) && now() - failure.failedAt < slowFailureMs) {
        if (before === undefined) throw failure.error;
        options.onStale?.({ key, reason: "error", error: failure.error });
        return before.value;
      }

      const fresh = start(key, load);
      if (before !== undefined && age < staleMs) {
        // Ninguem espera esta promessa: sem o `catch`, a falha dela derrubaria o
        // processo como rejeicao nao tratada.
        fresh.catch((error: unknown) => options.onStale?.({ key, reason: "error", error }));
        return before.value;
      }

      let handle: unknown;
      const deadline = new Promise<{ readonly kind: "deadline" }>((resolve) => {
        handle = setTimer(() => resolve({ kind: "deadline" }), options.deadlineMs);
      });
      const settled = fresh.then(
        (value) => ({ kind: "value" as const, value }),
        (error: unknown) => ({ kind: "error" as const, error }),
      );
      try {
        const outcome = await Promise.race([settled, deadline]);
        if (outcome.kind === "value") return outcome.value;
        if (before === undefined) {
          if (outcome.kind === "error") throw outcome.error;
          if (failure !== undefined) throw failure.error;
          throw new SitemapCountsPendingError(key);
        }
        if (outcome.kind === "error") options.onStale?.({ key, reason: "error", error: outcome.error });
        else options.onStale?.({ key, reason: "deadline" });
        return before.value;
      } finally {
        clearTimer(handle);
      }
    },
    reset() {
      previous.clear();
      inFlight.clear();
      slowFailures.clear();
      lane = Promise.resolve();
    },
  };
}
