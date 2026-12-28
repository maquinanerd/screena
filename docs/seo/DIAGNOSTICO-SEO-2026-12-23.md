# Diagnóstico de SEO da Cinerie — 23/12/2026

> **Fontes:** `https://cinerie.com` medido por requisição direta em 23/12/2026;
> Google Search Console (`sc-domain:cinerie.com`) e Google Analytics, só leitura; o
> código em `main` (`ac9a76a`).
>
> **Evidência:** **MEDIDO** (observado), **LI** (lido no código), **INFERIDO**
> (deduzido).
>
> **Estado:** publicado em 24/12/2026 (PR #362, `4b826bd`). As medidas das §1 a §4 são
> de antes; a conferência de depois está na §9.

---

## 1. Resumo

1. **O índice de sitemaps não respondia.** `/sitemap.xml` passou de 100 s em três
   tentativas seguidas, e a Cloudflare desiste nesse tempo. Corrigido. (§2.1)
2. **As páginas em si estão certas.** Em 96 páginas de todos os tipos, nenhuma tinha
   erro de status, canonical, título, imagem social ou dados estruturados. (§3)
3. **O Google ainda não conhece quase nada do site.** As 10 páginas principais estão
   indexadas. De 20 páginas internas da amostra, 17 nunca foram visitadas, inclusive as
   9 notícias. (§4)
4. **O tráfego do Google não voltou** desde a queda de 26–27/09: eram cerca de 590
   impressões por dia, hoje são de 15 a 20. Não há ação manual. (§4)
5. **O que mais pesa agora é decisão do dono:** os episódios são 59% dos endereços do
   sitemap e disputam as visitas do Google com filmes, séries e notícias. (§5)

---

## 2. O que foi corrigido

### 2.1 Sitemap

| Antes (MEDIDO) | Causa (LI) | Agora |
| --- | --- | --- |
| `/sitemap.xml` sem resposta em 100 s, três vezes | o prazo de 20 s era por tipo e se somava em sequência; logo após um deploy não havia prazo | um prazo só de 20 s; contagens guardadas por 30 min e preparadas 15 s depois da subida |
| `people-1` em 46,7 s; `people-4` com erro no Search Console | contagem refeita a cada pedido, e `OFFSET` reavaliava todas as linhas dos arquivos anteriores | contagem guardada; cada arquivo começa no ponto em que o anterior terminou |
| falha do banco virava lista vazia ou 404 | as duas respostas dizem ao Google que os endereços sumiram | `503` com `Retry-After`, que pede para voltar depois |

Comparação do código antigo com o novo num PostgreSQL real, com 63 mil filmes, 22 mil
séries e 49 mil pessoas (tempo da consulta de cada arquivo, em segundos):

| Arquivo | Antes | Depois |
| --- | --- | --- |
| pessoas, 2º | 2,85 | 1,46 |
| filmes, 5º | 0,43 | 0,08 |
| temporadas, 5º | 1,04 | 0,68 |

O primeiro arquivo de cada tipo leva o mesmo tempo de antes. Os endereços saíram
**idênticos** nos 6 arquivos com conteúdo que comparei. O ganho maior não está na tabela: a contagem,
que custava o mesmo que a consulta do arquivo, deixou de ser refeita a cada pedido.

O que fica guardado é a contagem, nunca a lista de endereços. Matéria despublicada some
do arquivo na leitura seguinte (a Cloudflare ainda pode segurar o arquivo por 15 min).

### 2.2 Página de autor

`/pt/autores/pablo-gameleira/` trazia todas as cerca de 9.300 matérias: 5,6 MB e 12,9 s.
O Google a visitou e não a indexou. Agora são 100 matérias por página, e o banco escolhe
quais. As páginas numeradas saem `noindex, follow` e apontam para a primeira.

### 2.3 Série pedida como filme

801 dos 817 erros 404 da auditoria de 30/10 eram `/pt/filmes/<slug-de-série>/`. Esse
endereço agora leva direto à série, e o inverso também. Quando o slug existe nos dois
lados, nada é desviado.

### 2.4 Listagens

- `/pt/em-breve/` e `/pt/onde-assistir/` ganharam os dados estruturados de coleção que as
  outras listagens já tinham.
- `/pt/explorar/` e `/pt/autores/` ganharam descrições que dizem o que há na página.
- `/pt/noticias/` mostra 24 matérias e agora aponta para as páginas de autor, onde estão
  as demais.
- `/pt/pessoas/` levava 38 s na primeira visita depois de um deploy. O preparo da subida
  cobre essa página também.

---

## 3. O que está certo

Amostra de 96 páginas (home, listagens, filmes, séries, temporadas, episódios, pessoas,
notícias e institucionais), MEDIDO:

- todas com status 200, `index, follow` e canonical apontando para si mesmas;
- um único H1, descrição, imagem social e dados estruturados do tipo certo;
- resposta em cerca de 1,9 s na maioria das páginas principais e fichas, e de 0,4 a 1,5 s
  em pessoas, temporadas e episódios. A pior foi a página de autor, com 12,9 s.

No Search Console, os dados estruturados de navegação das listagens passam sem aviso.

---

## 4. Google: onde o site está

| Medida | Valor |
| --- | --- |
| Cliques em 90 dias | 75 |
| Impressões em 90 dias | 4.232 |
| Posição média | 43,5 |
| Impressões por dia até 25/09 | ~590 |
| Impressões por dia hoje | 15 a 20 |
| Google Discover | 0 |
| Google Notícias | sem dados |
| Busca por "cinerie" | posição 1 |

- **A queda** coincide com a Spam Update de 24/09. O Search Console não mostra ação
  manual. A análise está na [auditoria de 30/10](AUDITORIA-SEO-2026-10-30.md), §2.
- **Indexação:** das 20 páginas internas inspecionadas, 2 estão indexadas, 1 foi visitada
  e recusada (a de autor) e 17 nunca foram visitadas.
- **Sitemaps:** 28 arquivos, com cerca de 232 mil endereços. `people-1` e `people-4`
  aparecem com erro; o `people-4` não é lido desde 06/12.
- **Origem das visitas em 28 dias (Analytics):** assistentes de IA 61 sessões, busca
  orgânica 33, acesso direto 29.

As correções deste ramo tiram obstáculos do caminho do Google. Elas não desfazem a perda
de posição, que depende de o Google reavaliar o site.

---

## 5. Decisões do dono

Nada aqui foi executado sem o sim dele. A decisão 1 foi aprovada em 28/12/2026; a 2 e a 3
seguem abertas.

1. **Episódios no índice.** São 136.541 endereços, 59% do sitemap, com 63 a 193 palavras
   por página na amostra. O Google visita cerca de 360 endereços por dia (medido em
   30/10), e 17 das 20 páginas da amostra ainda esperam a primeira visita.
   **Recomendação:** deixar no índice só os episódios das séries mais procuradas e, até
   filmes, séries e notícias serem visitados, tirar os demais. Isso muda a decisão de
   13/10 e atinge muitas páginas, então só o dono decide.
   **Aprovada pelo dono em 28/12/2026**, depois de ver a contagem no banco e os cortes
   comparados. A regra e os números estão em
   [`DECISOES-DO-DONO-2026-12-26.md`](DECISOES-DO-DONO-2026-12-26.md).
2. **Arquivo de notícias, filmes e séries.** As listagens mostram só o começo do catálogo.
   Páginas numeradas dariam ao Google um caminho por links até o resto, além do sitemap.
   **Recomendação:** começar pelas notícias.
3. **`robots.txt`.** A Cloudflare acrescenta um bloco próprio antes do nosso, e os dois se
   contradizem sobre o uso por IA: o nosso permite que assistentes usem o conteúdo nas
   respostas, o dela não diz isso. **Recomendação:** desligar o bloco gerenciado no painel
   da Cloudflare, já que os assistentes de IA são a maior origem de visitas.

---

## 6. Limitações conhecidas

- **Ficha inexistente.** O status 404 e o `noindex` saem certos, mas o texto "Página não
  encontrada" só aparece com JavaScript. É do Next, e não afeta a indexação.
- **Endereço repetido no redirecionamento.** Na primeira resposta de um 308 de ficha, o
  Next envia o cabeçalho `Location` duas vezes, com o mesmo valor. Já acontecia nos
  apelidos de slug (ex.: `/pt/filmes/a-origem-2010/`). Navegadores seguem normalmente; não
  foi possível confirmar o comportamento do Googlebot, que nunca visitou um deles na
  amostra.
- **Ficha de série sem cache** (T2 da auditoria de 30/10) e **tempo de resposta das
  listagens** (T3) continuam como estavam.
- **Descrições curtas** em algumas temporadas e episódios são de propósito: só dizem o que
  o banco sabe.

- **Índice incompleto logo depois de um deploy.** Ver §9.2.
- **Arquivos de pessoas e temporadas ainda lentos** quando a Cloudflare não os tem
  guardados. Ver §9.2.

---

## 7. Conferências

| Conferência | Resultado |
| --- | --- |
| Testes (`pnpm test`) | 8.651 passaram, 10 pulados (antes: 8.611 e 10) |
| Tipos, lint, `audit:invariants`, `audit:render`, `api:coverage` | sem erro |
| `pnpm build` | sem erro |
| `validate:route-cache` (Next e PostgreSQL reais) | 44 de 44 |
| `validate:seo-runtime`, `season-episode-routes`, `news-pages`, `person-eligibility`, `relevance-gate`, `movie-page`, `series-page`, `person-page`, `entity-indexes` | sem erro |

Os testes do CMS, do painel e da ingestão ficam para a conferência automática do GitHub:
este ramo não mexe neles.

A revisão independente do código achou 1 problema grave, 3 médios e 7 leves. O grave:
uma contagem que falhasse depois do prazo deixaria o sitemap inteiro em 503. Os quatro
primeiros foram corrigidos com teste. Recoloquei seis defeitos de propósito, um de cada
vez, e os testes pegaram todos. Dos leves, seis foram corrigidos e um foi aceito e documentado: o navegador
de quem passou por um desvio entre filme e série o guarda por até 4 h.

---

## 8. Depois de publicar

1. Nos primeiros minutos o `/sitemap.xml` pode responder `503`. Depois da primeira
   contagem, tem de responder `200` em menos de 1 s.
2. Abrir os 28 arquivos de sitemap, em especial `people-4`.
3. Abrir `/pt/autores/pablo-gameleira/` e um endereço de série em `/pt/filmes/`.
4. No Search Console, reenviar o `/sitemap.xml` e pedir nova leitura da página de autor.
5. Em duas semanas, comparar: páginas indexadas, erros 404 e a data de leitura de cada
   sitemap.

**Para desligar sem novo deploy:** `CINERIE_SITEMAP_WARMUP=off` desliga o preparo da
subida; `CINERIE_SURFACE_CACHE=off` desliga também as contagens guardadas. O detalhe está
em [`route-cache-and-isr-disk.md`](../operations/route-cache-and-isr-disk.md), §3.2.

---

## 9. Conferência no ar (24/12/2026)

### 9.1 O que melhorou

O site não saiu do ar na troca de versão: 104 leituras em 21 minutos, todas 200.

| Item | Antes | Depois (MEDIDO) |
| --- | --- | --- |
| `/sitemap.xml` | sem resposta em 100 s | 200 em 0,35 s, com os 28 arquivos |
| `/pt/autores/pablo-gameleira/` | 5,6 MB em 12,9 s | 92 KB em 0,78 s; `?pagina=2` sai `noindex, follow`; página inexistente dá 404 |
| `/pt/filmes/breaking-bad/` | 404 | 308 para `/pt/series/breaking-bad/` |
| `/pt/pessoas/` | 38 s na primeira visita | 0,98 s |
| `/pt/em-breve/` e `/pt/onde-assistir/` | sem dados de coleção | `CollectionPage` presente |

As 14 páginas conferidas têm o status, o `robots` e o canonical esperados.

Dos 28 arquivos do sitemap, abri 19: todos deram 200, sem endereço repetido dentro do
mesmo tipo. Os 9 que não abri são todos de episódios.

### 9.2 O que ainda não está bom

1. **Índice incompleto nos primeiros minutos.** Nas duas primeiras leituras depois da troca,
   o índice veio sem episódios (e, na primeira, sem temporadas), em cerca de 21 s. Menos de
   seis minutos depois da troca estava completo. A resposta saiu sem cache, então a
   Cloudflare não guardou a versão incompleta. INFERIDO: a contagem esperou 10 s por uma
   conexão livre do banco, desistiu, e o código tratou isso como falha, e não como "ainda
   não terminou". Correção sugerida: responder `503` também nesse caso.
2. **Arquivos lentos sem cache**, com o banco de produção (muito maior que o do teste):

   | Arquivo | Tempo |
   | --- | --- |
   | pessoas | 25 a 57 s |
   | temporadas | 47 e 54 s |
   | episódios | 6 a 33 s |
   | filmes e séries | 1 a 5 s |
   | notícias | 7 s |

   Todos cabem nos 100 s da Cloudflare. O `people-1` não melhorou: 57 s, contra 46,7 s
   antes, medido enquanto o preparo da subida ainda usava o banco. O ganho do teste da §2.1
   não se repetiu nesse arquivo.

### 9.3 Uma queda durante a medição

Em 23/12, às 18:12 UTC, a versão antiga ficou cerca de um minuto fora do ar. Eu tinha
pedido seis páginas ao mesmo tempo, entre elas o sitemap e a página de autor, e as seis
caíram juntas aos 20 s. INFERIDO: faltou memória (o serviço tem limite de 2 GB e ocupava
cerca de 800 MB). Não confirmei nos registros. Desde então as medidas são feitas uma por
vez.

### 9.4 Aviso ao Google (26/12/2026)

- **Mapa reenviado** no Search Console às 18:36 UTC. O Google o baixou no mesmo minuto, sem
  erro.
- **Todos os 29 arquivos** foram lidos pelo Google entre 25 e 26/12, com 0 erros e 0 avisos.
  Antes, `people-1` e `people-4` apareciam com erro, e o `people-4` não era lido desde 06/12.
- **Nova leitura pedida** para `/pt/autores/pablo-gameleira/`. O pedido entrou na fila
  prioritária. A última leitura era de 13/12, ainda da página de 5,6 MB, com o estado
  "Rastreada, mas não indexada no momento". O pedido não garante a entrada no índice.
- **O mapa cresceu** para 246.433 endereços, somados os 29 arquivos:

  | Tipo | Endereços |
  | --- | --- |
  | episódios | 147.470 (60%) |
  | pessoas | 33.154 |
  | filmes | 30.227 |
  | séries | 14.877 |
  | temporadas | 11.160 |
  | notícias | 9.531 |
  | páginas fixas | 14 |

  Eram 136.541 episódios no começo do diagnóstico. A decisão 1 da §5 fica mais pesada a
  cada dia.
- `people-2` foi lido com 10.001 endereços. É o previsto: quem passa a ser elegível entre
  duas contagens entra no meio de um arquivo já cheio, para não empurrar os seguintes.
