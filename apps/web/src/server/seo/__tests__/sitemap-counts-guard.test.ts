/**
 * sitemap-counts-guard — as contagens do sitemap nao se empilham e nunca seguram a
 * resposta alem do prazo.
 *
 * Medido em producao em 28/09/2026: a contagem de pessoas levava minutos, a borda
 * devolvia 524 (que nao guarda) e cada novo pedido disparava mais uma contagem —
 * 4 copias presas havia 16-24 min. O guarda trava as duas coisas; o que se prova
 * aqui e a regra, sem banco e sem esperar tempo de verdade.
 */

import { describe, expect, it, vi } from "vitest";

import {
  createCountsGuard,
  SITEMAP_COUNTS_DEADLINE_MS,
  SitemapCountsPendingError,
} from "../sitemap-counts-guard";

/** Relogio manual: o teste decide quando o prazo vence. */
function manualTimers() {
  const pending = new Map<number, () => void>();
  let next = 0;
  return {
    setTimer: (fn: () => void) => {
      next += 1;
      pending.set(next, fn);
      return next;
    },
    clearTimer: (handle: unknown) => {
      pending.delete(handle as number);
    },
    fireAll: () => {
      for (const [id, fn] of [...pending]) {
        pending.delete(id);
        fn();
      }
    },
    size: () => pending.size,
  };
}

/** Uma contagem que so termina quando o teste manda. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("sitemap-counts-guard", () => {
  it("o prazo fica bem abaixo dos 100 s da borda (a borda nao guarda 524)", () => {
    expect(SITEMAP_COUNTS_DEADLINE_MS).toBeLessThan(100_000 / 2);
  });

  it("sem contagem anterior: espera a fresca e a guarda", async () => {
    const guard = createCountsGuard<number>({ deadlineMs: 1_000, ...manualTimers() });
    await expect(guard.get("pessoas", async () => 42)).resolves.toBe(42);
  });

  it("pedidos simultaneos esperam a MESMA contagem (nunca duas em voo)", async () => {
    const timers = manualTimers();
    const guard = createCountsGuard<number>({ deadlineMs: 1_000, ...timers });
    const slow = deferred<number>();
    const load = vi.fn(() => slow.promise);
    const a = guard.get("pessoas", load);
    const b = guard.get("pessoas", load);
    const c = guard.get("pessoas", load);
    slow.resolve(7);
    await expect(Promise.all([a, b, c])).resolves.toEqual([7, 7, 7]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("com anterior e a nova DENTRO do prazo: a resposta e a nova (o comportamento de sempre)", async () => {
    const guard = createCountsGuard<number>({ deadlineMs: 1_000, ...manualTimers() });
    await guard.get("pessoas", async () => 1);
    await expect(guard.get("pessoas", async () => 2)).resolves.toBe(2);
  });

  it("com anterior e a nova ATRASADA: responde a anterior no prazo, e a nova a substitui quando termina", async () => {
    const timers = manualTimers();
    const onStale = vi.fn();
    const guard = createCountsGuard<number>({ deadlineMs: 1_000, onStale, ...timers });
    await guard.get("pessoas", async () => 100);

    const slow = deferred<number>();
    const load = vi.fn(() => slow.promise);
    const resposta = guard.get("pessoas", load);
    timers.fireAll(); // o prazo vence antes da contagem
    await expect(resposta).resolves.toBe(100);
    expect(onStale).toHaveBeenCalledWith({ key: "pessoas", reason: "deadline" });

    // Enquanto a contagem segue, um novo pedido NAO dispara outra.
    const outra = guard.get("pessoas", load);
    expect(load).toHaveBeenCalledTimes(1);
    slow.resolve(250);
    await expect(outra).resolves.toBe(250);
  });

  it("a contagem que terminou em segundo plano vira a resposta seguinte mesmo se a proxima atrasar", async () => {
    const timers = manualTimers();
    const guard = createCountsGuard<number>({ deadlineMs: 1_000, ...timers });
    await guard.get("pessoas", async () => 1);

    const slow = deferred<number>();
    const primeira = guard.get("pessoas", () => slow.promise);
    timers.fireAll();
    await expect(primeira).resolves.toBe(1);
    slow.resolve(2);
    await slow.promise;
    await Promise.resolve();

    const nunca = guard.get("pessoas", () => new Promise<number>(() => {}));
    timers.fireAll();
    await expect(nunca).resolves.toBe(2);
  });

  it("com anterior e a nova FALHANDO: responde a anterior e avisa; sem anterior, o erro sobe", async () => {
    const onStale = vi.fn();
    const guard = createCountsGuard<number>({ deadlineMs: 1_000, onStale, ...manualTimers() });
    await expect(guard.get("series", () => Promise.reject(new Error("banco fora")))).rejects.toThrow(
      "banco fora",
    );

    await guard.get("pessoas", async () => 9);
    const erro = new Error("timeout");
    await expect(guard.get("pessoas", () => Promise.reject(erro))).resolves.toBe(9);
    expect(onStale).toHaveBeenCalledWith({ key: "pessoas", reason: "error", error: erro });
  });

  it("resultado declarado nao guardavel nunca vira a anterior", async () => {
    const timers = manualTimers();
    const guard = createCountsGuard<number>({
      deadlineMs: 1_000,
      isStorable: (value) => value >= 0,
      ...timers,
    });
    await guard.get("pessoas", async () => -1);
    // Sem anterior guardada: o prazo vence e nao ha com que responder.
    const resposta = guard.get("pessoas", () => new Promise<number>(() => {}));
    timers.fireAll();
    await expect(resposta).rejects.toBeInstanceOf(SitemapCountsPendingError);
  });

  it("chaves diferentes (idioma, tipo, cobertura, chave de emergencia) nao se misturam", async () => {
    const guard = createCountsGuard<number>({ deadlineMs: 1_000, ...manualTimers() });
    await guard.get("pt-BR|people|relevance:on", async () => 10);
    await guard.get("pt-BR|people|relevance:off", async () => 20);
    await expect(guard.get("pt-BR|people|relevance:on", async () => 11)).resolves.toBe(11);
    await expect(guard.get("pt-BR|people|relevance:off", async () => 21)).resolves.toBe(21);
  });

  it("reset esquece anteriores (o validador precisa de rodada sem historico)", async () => {
    const timers = manualTimers();
    const guard = createCountsGuard<number>({ deadlineMs: 1_000, ...timers });
    await guard.get("pessoas", async () => 3);
    guard.reset();
    const resposta = guard.get("pessoas", () => new Promise<number>(() => {}));
    timers.fireAll();
    await expect(resposta).rejects.toBeInstanceOf(SitemapCountsPendingError);
  });

  it("sem anterior e ATRASADA: avisa que esta em andamento, e a mesma contagem serve o pedido seguinte", async () => {
    const timers = manualTimers();
    const guard = createCountsGuard<number>({ deadlineMs: 1_000, ...timers });
    const slow = deferred<number>();
    const load = vi.fn(() => slow.promise);
    const primeira = guard.get("pessoas", load);
    timers.fireAll();
    await expect(primeira).rejects.toBeInstanceOf(SitemapCountsPendingError);

    const segunda = guard.get("pessoas", load);
    slow.resolve(12);
    await expect(segunda).resolves.toBe(12);
    expect(load).toHaveBeenCalledTimes(1);
    expect(timers.size()).toBe(0);
  });

  it("janela: fresca nao toca no banco; vencida responde na hora e recarrega; velha demais espera", async () => {
    let agora = 0;
    let valor = 1;
    const load = vi.fn(async () => valor);
    const guard = createCountsGuard<number>({
      deadlineMs: 1_000,
      window: () => ({ freshMs: 100, staleMs: 1_000 }),
      now: () => agora,
      ...manualTimers(),
    });
    await expect(guard.get("pessoas", load)).resolves.toBe(1);
    valor = 2;
    agora = 99;
    await expect(guard.get("pessoas", load)).resolves.toBe(1);
    expect(load).toHaveBeenCalledTimes(1);

    agora = 500;
    await expect(guard.get("pessoas", load)).resolves.toBe(1); // a anterior, sem esperar
    expect(load).toHaveBeenCalledTimes(2);
    await expect(guard.get("pessoas", load)).resolves.toBe(2); // a recarga ja chegou

    valor = 3;
    agora = 5_000;
    await expect(guard.get("pessoas", load)).resolves.toBe(3);
  });

  it("recarga em segundo plano que FALHA mantem a anterior e avisa, sem rejeicao solta", async () => {
    let agora = 0;
    const onStale = vi.fn();
    const guard = createCountsGuard<number>({
      deadlineMs: 1_000,
      window: () => ({ freshMs: 100, staleMs: 1_000 }),
      now: () => agora,
      onStale,
      ...manualTimers(),
    });
    await guard.get("pessoas", async () => 8);
    agora = 500;
    const erro = new Error("banco fora");
    await expect(guard.get("pessoas", () => Promise.reject(erro))).resolves.toBe(8);
    await vi.waitFor(() =>
      expect(onStale).toHaveBeenCalledWith({ key: "pessoas", reason: "error", error: erro }),
    );
  });

  it("falha DEPOIS do prazo: o pedido seguinte recebe o ERRO, e nao 'ainda em andamento' para sempre", async () => {
    // Achado da revisao de 23/12/2026: a falha chegava sem ninguem esperando, nada
    // era guardado, e cada visita recomecava do zero. Um tipo que sempre estoura o
    // tempo deixaria o index inteiro em 503.
    let agora = 0;
    const timers = manualTimers();
    const onFailure = vi.fn();
    const guard = createCountsGuard<number>({
      deadlineMs: 1_000,
      slowFailureMs: 10_000,
      now: () => agora,
      onFailure,
      ...timers,
    });
    const lenta = deferred<number>();
    const primeira = guard.get("pessoas", () => lenta.promise);
    timers.fireAll();
    await expect(primeira).rejects.toBeInstanceOf(SitemapCountsPendingError);
    const erro = new Error("statement timeout");
    agora = 5_000;
    lenta.reject(erro);
    await vi.waitFor(() => expect(onFailure).toHaveBeenCalledWith({ key: "pessoas", error: erro }));

    // Falha recente: responde na hora com ela, sem outra contagem condenada.
    const load = vi.fn(() => new Promise<number>(() => {}));
    agora = 6_000;
    await expect(guard.get("pessoas", load)).rejects.toBe(erro);
    expect(load).not.toHaveBeenCalled();

    // Passado o descanso, tenta de novo; se tambem atrasar, a resposta e o erro conhecido.
    agora = 20_000;
    const terceira = guard.get("pessoas", load);
    timers.fireAll();
    await expect(terceira).rejects.toBe(erro);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("falha lenta com anterior: segue respondendo a anterior, sem repetir a contagem", async () => {
    let agora = 0;
    const timers = manualTimers();
    const guard = createCountsGuard<number>({
      deadlineMs: 1_000,
      slowFailureMs: 10_000,
      now: () => agora,
      ...timers,
    });
    await guard.get("pessoas", async () => 7);
    const lenta = deferred<number>();
    const resposta = guard.get("pessoas", () => lenta.promise);
    timers.fireAll();
    await expect(resposta).resolves.toBe(7);
    agora = 5_000;
    lenta.reject(new Error("statement timeout"));
    await lenta.promise.catch(() => undefined);
    await Promise.resolve();
    const load = vi.fn(async () => 9);
    await vi.waitFor(async () => expect(await guard.get("pessoas", load)).toBe(7));
    expect(load).not.toHaveBeenCalled();
    agora = 20_000;
    await expect(guard.get("pessoas", load)).resolves.toBe(9);
  });

  it("falha RAPIDA (banco fora por um instante) nao segura a visita seguinte", async () => {
    const guard = createCountsGuard<number>({
      deadlineMs: 1_000,
      slowFailureMs: 10_000,
      now: () => 0,
      ...manualTimers(),
    });
    await expect(guard.get("pessoas", () => Promise.reject(new Error("caiu")))).rejects.toThrow("caiu");
    await expect(guard.get("pessoas", async () => 5)).resolves.toBe(5);
  });

  it("em fila, uma contagem por vez, e a que falha nao trava a seguinte", async () => {
    const guard = createCountsGuard<number>({ deadlineMs: 1_000, serial: true, ...manualTimers() });
    const pessoas = deferred<number>();
    const temporadas = vi.fn(async () => 2);
    const a = guard.get("pessoas", () => pessoas.promise);
    const b = guard.get("temporadas", temporadas);
    await Promise.resolve();
    await Promise.resolve();
    expect(temporadas).not.toHaveBeenCalled();
    pessoas.reject(new Error("caiu"));
    await expect(a).rejects.toThrow("caiu");
    await expect(b).resolves.toBe(2);
  });
});
