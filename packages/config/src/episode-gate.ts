/**
 * episode-gate.ts — os NUMEROS e a CHAVE do portao de PROCURA dos episodios.
 *
 * O episodio so vai ao indice quando a SERIE dona tem procura medida em votos no
 * TMDB. A regra se soma ao portao de conteudo de 22/09/2026 (sinopse e imagem
 * proprias) e nunca o substitui. A pagina do episodio continua no ar, com
 * `noindex, follow`, e volta sozinha ao indice quando a serie cruza o corte.
 *
 * Serie BRASILEIRA tem corte proprio, menor: os votos do TMDB vem do mundo todo, e
 * uma serie muito vista so no Brasil junta poucos la. Medido em producao em
 * 26/12/2026: Turma da Monica tem 22 votos, Sitio do Picapau Amarelo tem 18.
 *
 * Os numeros moram AQUI, num lugar so: a funcao pura de `@screena/seo` (pagina) e
 * o SQL do sitemap leem as mesmas constantes.
 *
 * Medicao, cortes comparados e decisao: `docs/seo/DECISOES-DO-DONO-2026-12-26.md`.
 */

/** Votos da serie dona no TMDB a partir dos quais os episodios vao ao indice. */
export const EPISODE_GATE_MIN_SERIES_VOTES = 1000

/** O pais cujas series usam o corte menor (`tv_show_origin_countries`). */
export const EPISODE_GATE_HOME_COUNTRY = 'BR'

/** O corte das series do `EPISODE_GATE_HOME_COUNTRY`. */
export const EPISODE_GATE_MIN_HOME_SERIES_VOTES = 10

/** Nome da variavel da chave de EMERGENCIA. */
export const EPISODE_GATE_ENV_VAR = 'CINERIE_EPISODE_GATE'

/** O unico valor que desliga o portao. */
export const EPISODE_GATE_OFF_VALUE = 'off'

/**
 * O portao esta ligado? Le o ambiente NA CHAMADA (runtime, nunca build-arg).
 *
 * So `off` (sem diferenciar caixa, com espacos das pontas ignorados) desliga. Um
 * valor malformado nunca reabre o indice por acidente — o mesmo contrato de
 * `isRelevanceGateEnabled`.
 */
export function isEpisodeGateEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  const raw = env[EPISODE_GATE_ENV_VAR]
  if (raw === undefined) return true
  return raw.trim().toLowerCase() !== EPISODE_GATE_OFF_VALUE
}
