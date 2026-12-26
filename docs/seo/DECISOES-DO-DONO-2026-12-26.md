# Proposta ao dono — 26/12/2026 (episódios no índice só das séries procuradas)

> **Status: PROPOSTA, aguardando o sim do dono.** O `CLAUDE.md` §6 reserva a ele a
> indexação em massa. Em 26/12/2026 ele autorizou **preparar** a mudança e ver os
> números antes ("Sim, prepare"). Não autorizou publicar. Quando ele decidir, esta
> linha passa a dizer o quê e quando.
>
> Se aprovada, substitui a **H2** de
> [`DECISOES-DO-DONO-2026-10-13.md`](DECISOES-DO-DONO-2026-10-13.md) ("Episódios
> continuam como estão").

---

## P1 · A regra

O episódio só vai ao índice do Google quando a **série dona** tem procura, medida em
votos no TMDB:

- série com **1.000 votos ou mais**; ou
- série **brasileira** com **10 votos ou mais**.

A regra **se soma** ao portão de 22/09/2026 (sinopse de 60+ caracteres, imagem própria
e série dona no índice). Não substitui nada dele.

Quem sai fica **no ar**, com `noindex, follow`, e fora do mapa do site. **Volta
sozinho** quando a série cruza o corte: a sincronização do detalhe atualiza
`tv_shows.vote_count_tmdb`, e a página e o mapa leem esse número a cada geração.

**O que não muda:** temporadas, séries, filmes, pessoas e notícias; listagens e busca;
nada é apagado.

## P2 · Os números

Contagem única no banco de produção em 26/12/2026, só leitura, com
[`simulacao-episodios-no-indice.sql`](../operations/simulacao-episodios-no-indice.sql).
O total de hoje bateu com o que o Google leu no mapa: **147.470 episódios de 5.386
séries**.

| | Hoje | Com a regra | Saem |
| --- | --- | --- | --- |
| Episódios no índice | 147.470 | **53.593** (36%) | 93.877 (64%) |
| Séries com episódio no índice | 5.386 | 731 | 4.655 |
| Endereços no mapa inteiro | 246.433 | 152.556 | 93.877 |

### Cortes comparados

Episódios que ficariam no índice (e séries), por combinação de cortes:

| Corte geral | Brasileiras com 1+ voto | **10+ votos** | 20+ votos | 50+ votos |
| --- | --- | --- | --- | --- |
| 500 votos | 78.426 (1.347) | 70.572 (1.181) | 65.593 (1.118) | 59.582 (1.054) |
| **1.000 votos** | 61.447 (897) | **53.593 (731)** | 48.614 (668) | 42.603 (604) |
| 2.000 votos | 44.723 (573) | 36.869 (407) | 31.890 (344) | 25.879 (280) |

## P3 · Por que mexer

- De 22/09 a 25/12/2026, **58 páginas de episódio** apareceram na busca do Google,
  somando 84 exibições e **nenhum clique**. São 60% dos endereços do mapa.
- O Google visita perto de 360 páginas do site por dia. Nesse ritmo, uma volta
  completa no mapa de hoje leva quase dois anos; com a regra, pouco mais de um.

## P4 · Por que estes cortes

**1.000 votos.** Das 58 páginas, 57 são de séries cujo endereço continua o mesmo.
Separadas pelos votos da série:

| Episódios de | Episódios no índice | Páginas que apareceram | Por mil episódios |
| --- | --- | --- | --- |
| Estrangeiras, 1.000+ votos | 40.578 | 32 | 0,79 |
| Estrangeiras, 1 a 999 votos | 83.465 | 16 | 0,19 |
| Brasileiras, 10+ votos | 13.015 | 3 | 0,23 |
| Brasileiras, menos de 10 votos | — | 6 | — |

Acima de 1.000 votos o episódio aparece cerca de quatro vezes mais. É a melhor
separação que a amostra permite, e a amostra é **pequena**: serve para escolher a
ordem de grandeza, não para provar um número exato.

**10 votos para as brasileiras é escolha editorial, não resultado da medição.** Quem
vota no TMDB é gente do mundo todo, e o voto mede mal o que se procura no Brasil:
*Porta dos Fundos* tem 27 votos, *Turma da Mônica* tem 22, *Sítio do Picapau Amarelo*
tem 18. Com o corte geral, só *Avenida Brasil* e *Os Dez Mandamentos* ficariam. O
custo é de 12.796 episódios a mais no índice.

## P5 · O que se perde

- **22 das 57 páginas** que já apareceram no Google sairiam (36 das 83 exibições),
  entre elas a de *Três Espiãs Demais*, a mais vista, com 10 exibições. Nenhuma tinha
  clique.
- **Série nova demora a entrar.** Dos 8.722 episódios exibidos nos últimos 12 meses,
  só 541 são de séries com 1.000+ votos, mais os das brasileiras. A página da série e
  a da temporada seguem no índice desde o primeiro dia.

## P6 · Chave de emergência: `CINERIE_EPISODE_GATE=off`

Variável do serviço `screen-app`, lida em runtime, nunca build-arg. Ausente ou com
outro valor, a regra vale. Com `off`, os episódios voltam ao critério de 22/09 na
página e no mapa.

## P7 · Onde está no código

| Peça | Arquivo |
| --- | --- |
| Números e chave | `packages/config/src/episode-gate.ts` |
| Regra pura | `hasEpisodeDemand` e `evaluateEpisodeQualityGate`, em `packages/seo/src/entity-quality-gates.ts` |
| Página | `apps/web/src/server/seo/episode-demand.ts`, chamado por `episode-page.ts` |
| Mapa do site | trecho `PROCURA DA SERIE`, nas duas consultas de `sitemap-index.ts` |
| Prova em PostgreSQL real | `validate:season-episode-routes`, verificações 35 a 39 |

## P8 · Como acompanhar

Comparar no Search Console, um mês depois de publicar: páginas indexadas, exibições de
`/pt/series/` e a data da última leitura das páginas de série e de filme. Se as
exibições de episódios de séries procuradas não subirem, a regra não atrapalhou, mas
também não resolveu.
