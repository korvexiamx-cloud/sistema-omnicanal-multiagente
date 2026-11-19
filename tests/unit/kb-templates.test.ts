import { describe, expect, it } from "vitest";
import { KB_TEMPLATES, cleanTemplateAnswer, hasPlaceholder, templateAnswer } from "@/lib/kb-templates";

const articulo = KB_TEMPLATES.find((t) => t.id === "articulo")!;

describe("plantillas de conocimiento", () => {
  it("hay plantilla de artículo, ubicación y persona", () => {
    expect(KB_TEMPLATES.map((t) => t.id)).toEqual(["articulo", "ubicacion", "persona"]);
  });

  it("la respuesta inicial trae una línea por campo", () => {
    const lines = templateAnswer(articulo).split("\n");
    expect(lines).toHaveLength(articulo.fields.length);
    expect(lines[0]).toBe("Qué es: ");
  });

  it("quita solo las líneas que quedaron en blanco", () => {
    const filled = "Qué es: Servicio A\nPrecio: $500\nIncluye: \nGarantía:";
    expect(cleanTemplateAnswer(filled, articulo)).toBe("Qué es: Servicio A\nPrecio: $500");
  });

  it("no toca líneas que no son de la plantilla", () => {
    const text = "Precio: $500\nNota importante:\nSe cobra aparte";
    expect(cleanTemplateAnswer(text, articulo)).toBe("Precio: $500\nNota importante:\nSe cobra aparte");
  });

  it("detecta marcadores sin reemplazar", () => {
    expect(hasPlaceholder("Información de [nombre del artículo]")).toBe(true);
    expect(hasPlaceholder("Información de Servicio A")).toBe(false);
  });
});
