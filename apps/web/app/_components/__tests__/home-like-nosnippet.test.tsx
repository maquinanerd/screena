// @vitest-environment jsdom

/**
 * home-like-nosnippet.test.tsx — as vitrines da home, de `/pt/filmes/` e de
 * `/pt/series/` ficam fora do trecho que o Google mostra na busca.
 *
 * O DEFEITO (14/12/2026): o resultado de "Cinerie" trazia, no lugar da descricao,
 * os textos dos cards colados — "Filmes em alta · Dia Ruim · … Ver detalhes. Seu
 * mes em…".
 */

import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HomeLike } from "../home-like";
import { EMPTY_HOME_EDITORIAL_HIGHLIGHTS } from "../../../src/lib/home-editorial-presenter";

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("trecho da busca", () => {
  it("TODO o template vive dentro de um `div data-nosnippet`, ja no HTML do servidor", () => {
    const markup = renderToStaticMarkup(
      <HomeLike
        adPrefix="teste"
        editorialHighlights={EMPTY_HOME_EDITORIAL_HIGHLIGHTS}
        emptyMessage="vazio"
        heroSlides={[]}
        movieCards={[
          {
            kind: "movie",
            entityId: null,
            title: "Dia Ruim",
            href: "/pt/filmes/dia-ruim/",
            meta: null,
            image: null,
            screenScore: null,
          },
        ]}
        newsCards={[]}
        rankingPanels={[]}
        seriesCards={[]}
        showMoviesBand
        showSeriesBand={false}
        tickerItems={[]}
        upcoming={{ items: [], vertical: "movie", route: "/pt/filmes/" }}
        vertical="movies"
      />,
    );
    const root = document.createElement("div");
    root.innerHTML = markup;
    expect(root.childElementCount).toBe(1);
    const wrapper = root.firstElementChild;
    // O Google so aceita o atributo em div, section e span.
    expect(wrapper?.tagName).toBe("DIV");
    expect(wrapper?.hasAttribute("data-nosnippet")).toBe(true);
    // O conteudo continua la, e o link tambem: sai do trecho, nao da pagina.
    expect(wrapper?.textContent).toContain("Dia Ruim");
    expect(wrapper?.querySelector('a[href="/pt/filmes/dia-ruim/"]')).not.toBeNull();
  });
});
