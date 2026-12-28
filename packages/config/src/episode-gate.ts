/**
 * episode-gate.ts — os NUMEROS e a CHAVE do portao de PROCURA dos episodios.
 *
 * O episodio so vai ao indice quando a SERIE dona tem procura medida em votos no
 * TMDB. A regra se soma ao portao de conteudo de 22/09/2026 (sinopse e imagem
 * proprias) e nunca o substitui. A pagina do episodio continua no ar, com
 * `noindex, follow`, e volta sozinha ao indice quando a serie cruza o corte.
 *
 * Serie BRASILEIRA fica sempre: quem vota no TMDB e o mundo todo, e o voto mede mal
 * o que se procura no Brasil. Medido em producao em 26/12/2026: Porta dos Fundos tem
 * 27 votos, Turma da Monica tem 22 e Sitio do Picapau Amarelo tem 18.
 *
 * Os valores moram AQUI, num lugar so: a funcao pura de `@screena/seo` (pagina) e
 * o SQL do sitemap leem as mesmas constantes.
 *
 * Medicao, cortes comparados e decisao: `docs/seo/DECISOES-DO-DONO-2026-12-26.md`.
 */

/** Votos da serie dona no TMDB a partir dos quais os episodios vao ao indice. */
export const EPISODE_GATE_MIN_SERIES_VOTES = 1000

/** O pais cujas series ficam com qualquer numero de votos (`tv_show_origin_countries`). */
export const EPISODE_GATE_HOME_COUNTRY = 'BR'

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
