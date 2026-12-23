/**
 * other-vertical.ts — o endereco certo de uma obra pedida na vertical errada.
 *
 * `/pt/filmes/drake-e-josh/` e o endereco de uma SERIE escrito como filme. A
 * auditoria de 30/10/2026 (T1) mediu 801 dos 817 erros 404 do Search Console nesse
 * formato: links que o proprio "Mais como este" publicou ate a #253, e que o Google
 * continua revisitando. Responder 404 joga fora a visita; a ficha existe.
 *
 * SO QUANDO NAO HA DUVIDA: se a vertical pedida tem uma obra com esse slug, nao ha
 * desvio, mesmo que ela nao abra. Slug igual nas duas verticais e caso real, e
 * adivinhar qual das duas o leitor queria seria errado metade das vezes. A mesma
 * condicao impede volta em circulo: ir de filme para serie exige que o filme NAO
 * exista, e voltar exigiria que existisse.
 *
 * Roda so no caminho do 404: quem abre uma ficha que existe nao paga por isto.
 *
 * SERVER-ONLY: nunca importado por um client component.
 */

import { getPrismaClient } from "@screena/db/server";

import { detailPath, MOVIES_INDEX_PATH, SERIES_INDEX_PATH } from "../lib/routes";

const LANGUAGE_CODE = "pt-BR";

export async function otherVerticalPath(
  requested: "movie" | "tv",
  slug: string,
): Promise<string | null> {
  const prisma = getPrismaClient();
  const rows = await prisma.slug.findMany({
    where: { entityType: { in: ["movie", "tv"] }, languageCode: LANGUAGE_CODE, slug },
    select: { entityType: true, entityId: true },
  });
  const [only] = rows;
  if (only === undefined || rows.length > 1 || only.entityType === requested) return null;

  // Direto no canonico: o slug pedido pode ser um apelido antigo, e dois
  // redirecionamentos seguidos custam uma viagem a mais.
  const canonical = await prisma.slug.findFirst({
    where: {
      entityType: only.entityType,
      entityId: only.entityId,
      languageCode: LANGUAGE_CODE,
      isCanonical: true,
    },
    select: { slug: true },
  });
  return detailPath(
    only.entityType === "movie" ? MOVIES_INDEX_PATH : SERIES_INDEX_PATH,
    canonical?.slug ?? slug,
  );
}
