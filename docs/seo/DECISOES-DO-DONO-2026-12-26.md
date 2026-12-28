# Decisão do dono — proposta em 26/12/2026, aprovada em 28/12/2026 (episódios no índice só das séries procuradas)

> **Status: APROVADA pelo dono em 28/12/2026.** O `CLAUDE.md` §6 reserva a ele a
> indexação em massa. Em 26/12/2026 ele autorizou **preparar** a mudança e ver os
> números antes ("Sim, prepare"). Em 28/12/2026, com os números de P2 e as perdas de
> P5 à vista, respondeu **"Sim, pode publicar"**: enviar, juntar na `main` e publicar
> a regra de P1, com o corte de 1.000 votos e a exceção para toda série brasileira.
>
> Substitui a **H2** de
> [`DECISOES-DO-DONO-2026-10-13.md`](DECISOES-DO-DONO-2026-10-13.md) ("Episódios
> continuam como estão").

---

## P1 · A regra

O episódio só vai ao índice do Google quando a **série dona** tem procura:

- série com **1.000 votos ou mais** no TMDB; ou
- série **brasileira**, com qualquer número de votos.

A regra **se soma** ao portão de 22/09/2026 (sinopse de 60+ caracteres, imagem própria
e série dona no índice). Não substitui nada dele.

Quem sai fica **no ar**, com `noindex, follow`, e fora do mapa do site. Volta sozinho
quando a série cruza o corte, depois da próxima sincronização dela com o TMDB (até 30
dias, se a série já terminou).

**O que não muda:** temporadas, séries, filmes, pessoas e notícias; listagens e busca;
nada é apagado.

## P2 · Os números

Contagem no banco de produção em 26/12/2026, só leitura, com
[`simulacao-episodios-no-indice.sql`](../operations/simulacao-episodios-no-indice.sql).
O total de hoje bateu com o que o Google leu no mapa: **147.470 episódios de 5.386
séries**.

| | Hoje | Com a regra | Saem |
| --- | --- | --- | --- |
| Episódios no índice | 147.470 | **63.760** (43%) | 83.710 (57%) |
| Séries com episódio no índice | 5.386 | 937 | 4.449 |
| Endereços no mapa inteiro | 246.433 | 162.723 | 83.710 |

Dos 63.760 que ficam, 40.578 são de séries estrangeiras com 1.000+ votos e 23.182 são de
374 séries brasileiras.

### Cortes comparados

Episódios que ficariam no índice (e séries):

| Corte de votos | Sem exceção para brasileiras | Brasileiras com 10+ votos | **Todas as brasileiras** |
| --- | --- | --- | --- |
| 500 | 57.809 (1.016) | 70.572 (1.181) | 80.739 (1.387) |
| **1.000** | 40.797 (565) | 53.593 (731) | **63.760 (937)** |
| 2.000 | 23.854 (239) | 36.869 (407) | 47.036 (613) |

## P3 · Por que mexer

- De 22/09 a 25/12/2026, **58 páginas de episódio** apareceram na busca do Google,
  somando 84 exibições e **nenhum clique**. São 60% dos endereços do mapa.
- O Google visita perto de 360 páginas do site por dia. Nesse ritmo, uma volta completa
  no mapa leva 23 meses hoje e 15 com a regra.

## P4 · Por que este corte

Das 58 páginas, 57 são de séries cujo endereço continua o mesmo:

| Episódios de séries | Episódios no índice | Páginas que apareceram | Por mil episódios |
| --- | --- | --- | --- |
| Estrangeiras, 1.000+ votos | 40.578 | 32 | 0,79 |
| Estrangeiras, menos de 1.000 votos | 83.710 | 16 | 0,19 |
| Brasileiras, 10+ votos | 13.015 | 3 | 0,23 |
| Brasileiras, menos de 10 votos | 10.167 | 6 | 0,59 |

**1.000 votos.** Acima do corte, o episódio estrangeiro aparece cerca de quatro vezes
mais. A amostra é **pequena**: serve para escolher a ordem de grandeza, não para provar
um número exato.

**Brasileiras sempre.** O primeiro rascunho desta proposta exigia 10 votos das
brasileiras. A amostra derrubou esse corte: as que sairiam apareceram mais do que as que
ficariam. Quem vota no TMDB é gente do mundo todo, e o voto mede mal o que se procura no
Brasil: *Porta dos Fundos* tem 27 votos, *Turma da Mônica* tem 22 e *Sítio do Picapau
Amarelo* tem 18. Sem a exceção, só *Avenida Brasil* e *Os Dez Mandamentos* ficariam. O
custo é de 22.963 episódios a mais no índice.

## P5 · O que se perde

- **16 das 57 páginas** que já apareceram no Google sairiam (26 das 83 exibições), entre
  elas a de *Três Espiãs Demais*, a mais vista, com 10 exibições. Nenhuma tinha clique.
- **Série estrangeira nova demora a entrar**, porque leva tempo para juntar votos. Dos
  8.692 episódios exibidos nos últimos 12 meses, 2.452 ficam. A página da série segue no
  índice, e a da temporada também, quando tem sinopse própria ou três episódios com
  sinopse.

## P6 · Chave de emergência: `CINERIE_EPISODE_GATE=off`

Variável do serviço `screen-app`, lida em runtime, nunca build-arg. Ausente ou com outro
valor, a regra vale. Com `off`, os episódios voltam ao critério de 22/09 na página e no
mapa. Mudar a variável no painel exige implantar o serviço de novo.
Para o painel Cobertura acompanhar, a mesma variável vai também no `screen-cron` e no
serviço do admin.

## P7 · Onde está no código

| Peça | Arquivo |
| --- | --- |
| Corte e chave | `packages/config/src/episode-gate.ts` |
| Regra pura | `hasEpisodeDemand` e `evaluateEpisodeQualityGate`, em `packages/seo/src/entity-quality-gates.ts` |
| Página | `apps/web/src/server/seo/episode-demand.ts`, chamado por `episode-page.ts` |
| Mapa do site | trecho `PROCURA DA SERIE`, nas duas consultas de `sitemap-index.ts` |
| Painel Cobertura | `seriesDemandSql`, em `services/sync/src/scheduler/runtime/coverage.ts` (medida `coverage/v2`) |
| Prova em PostgreSQL real | `validate:season-episode-routes`, verificações 35 a 41 |

**Arquivos do mapa.** Os de episódio passam de 10.000 para 4.000 endereços
(`EPISODE_URLS_PER_FILE`), 16 arquivos no lugar de 15. O tempo de cada um depende de
quantos episódios o banco percorre, e não de quantos ele lista. A 10.000, com mais da
metade fora, cada arquivo percorreria mais que o dobro e poderia passar do limite de 90
segundos.

**No painel**, a contagem de episódios indexáveis cai no dia em que a regra entrar no ar.
É a regra nova, não perda de dado.

## P8 · Como acompanhar

Comparar no Search Console, um mês depois de publicar: páginas indexadas, exibições de
`/pt/series/` e a data da última leitura das páginas de série e de filme. Se as exibições
de séries e filmes não subirem, a regra não atrapalhou, mas também não resolveu.
