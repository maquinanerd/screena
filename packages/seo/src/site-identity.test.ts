/**
 * A identidade unica da organizacao e do site.
 *
 * O que se trava: um `@id` estavel por no, independente de barra final na origem;
 * a home canonica como URL da organizacao e do `publisher`; e a RAIZ do dominio
 * como URL do `WebSite`.
 */

import { describe, expect, it } from "vitest";

import {
  organizationId,
  publicHomeUrl,
  PUBLIC_HOME_PATH,
  siteRootUrl,
  websiteId,
} from "./site-identity.js";

describe("identidade do site", () => {
  it("(1) um @id por no, com fragmento — identificador, nao endereco", () => {
    expect(organizationId("https://cinerie.com")).toBe("https://cinerie.com/#organization");
    expect(websiteId("https://cinerie.com")).toBe("https://cinerie.com/#website");
  });

  it("(2) barra final ou espaco na origem nao mudam a identidade", () => {
    expect(organizationId(" https://cinerie.com/ ")).toBe(organizationId("https://cinerie.com"));
    expect(websiteId("https://cinerie.com//")).toBe(websiteId("https://cinerie.com"));
  });

  it("(3) a URL publica da Organization e do publisher e a home canonica", () => {
    expect(PUBLIC_HOME_PATH).toBe("/pt/");
    expect(publicHomeUrl("https://cinerie.com/")).toBe("https://cinerie.com/pt/");
  });

  /**
   * O nome do site na busca sai do `WebSite`, e o Google so aceita `url` no nivel
   * do dominio ou subdominio. Com `/pt/` ele exibia "cinerie.com" (14/12/2026).
   */
  it("(4) a URL do WebSite e a raiz do dominio, nunca um subdiretorio", () => {
    for (const origin of ["https://cinerie.com", "https://cinerie.com/", " https://cinerie.com// "]) {
      expect(siteRootUrl(origin)).toBe("https://cinerie.com/");
      expect(new URL(siteRootUrl(origin)).pathname).toBe("/");
    }
  });
});
