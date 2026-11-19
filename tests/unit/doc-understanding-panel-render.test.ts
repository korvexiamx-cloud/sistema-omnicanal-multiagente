import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/permissions-provider", () => ({ useCan: () => true }));

import { DocUnderstandingPanel } from "@/components/agent/doc-understanding-panel";

describe("panel de lectura de archivos", () => {
  const docs = renderToStaticMarkup(createElement(DocUnderstandingPanel, { mode: "documentos" }));
  const media = renderToStaticMarkup(createElement(DocUnderstandingPanel, { mode: "imagenes" }));

  it("sale CONTRAÍDO: un solo recuadro, solo el encabezado", () => {
    for (const html of [docs, media]) {
      expect(html).toContain('aria-expanded="false"');
      expect(html).not.toContain("Probar un archivo");
      expect(html).not.toContain("Qué lee");
      expect((html.match(/rounded-xl border/g) ?? []).length).toBeLessThanOrEqual(1);
    }
  });

  it("ocupa todo el ancho (sin max-w)", () => {
    expect(docs).not.toMatch(/max-w-(3xl|2xl|xl)/);
    expect(media).not.toMatch(/max-w-(3xl|2xl|xl)/);
  });

  it("cada pestaña tiene su propio contexto", () => {
    expect(docs).toContain("Lectura de documentos");
    expect(media).toContain("Lectura de imágenes y videos");
    expect(docs).not.toBe(media);
  });
});
