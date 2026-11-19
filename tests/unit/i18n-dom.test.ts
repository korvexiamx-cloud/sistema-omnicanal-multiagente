import { describe, expect, it } from "vitest";
import { buildTranslator, translateDates } from "@/lib/i18n-dom";
import { DICT_EN } from "@/lib/i18n-dict-en";

const tr = buildTranslator({
  Guardar: "Save",
  "Categoría: {0}": "Category: {0}",
  "{0} sin leer": "{0} unread",
  "{0} de {1} avisos activos": "{0} of {1} alerts active",
  "Aún no hay formatos.": "There are no formats yet.",
});

describe("traductor de la interfaz (ES → EN)", () => {
  it("traduce coincidencias exactas y conserva los espacios de los extremos", () => {
    expect(tr("Guardar")).toBe("Save");
    expect(tr("  Guardar\n")).toBe("  Save\n");
  });

  it("ignora diferencias de saltos y espacios dentro del texto", () => {
    expect(tr("Aún   no hay\n formatos.")).toBe("There are no formats yet.");
  });

  it("deja igual lo que no está en el diccionario (jamás inventa)", () => {
    expect(tr("Texto del negocio que escribió el cliente")).toBe("Texto del negocio que escribió el cliente");
  });

  it("resuelve patrones con huecos", () => {
    expect(tr("Categoría: Servicios")).toBe("Category: Servicios");
    expect(tr("5 sin leer")).toBe("5 unread");
    expect(tr("2 de 3 avisos activos")).toBe("2 of 3 alerts active");
  });

  it("también traduce los rótulos en mayúsculas", () => {
    expect(tr("GUARDAR")).toBe("SAVE");
  });

  it("pasa a inglés las fechas que da Intl en español", () => {
    expect(translateDates("jue 8 de oct")).toBe("Thu, Oct 8");
    expect(translateDates("sáb 3 de oct")).toBe("Sat, Oct 3");
    expect(translateDates("5–11 De Octubre 2026")).toBe("October 5–11, 2026");
    expect(translateDates("8 de octubre de 2026")).toBe("October 8, 2026");
    expect(translateDates("8 de oct")).toBe("Oct 8");
    expect(translateDates("Guardar")).toBe("Guardar");
  });

  it("el traductor aplica las fechas cuando no hay frase del diccionario", () => {
    expect(tr("vie 9 de oct")).toBe("Fri, Oct 9");
  });
});

describe("diccionario de la interfaz", () => {
  const real = buildTranslator(DICT_EN);

  it("traduce frases reales de la pantalla", () => {
    expect(real("Conversaciones diarias")).toBe("Daily conversations");
    expect(real("Mapa de calor de mensajes entrantes")).toBe("Heat map of incoming messages");
    expect(real("0 sin leer")).toBe("0 unread");
    expect(real("Pipeline abierto")).toBe("Open pipeline");
  });

  it("no deja llaves vacías ni traducciones vacías", () => {
    for (const [k, v] of Object.entries(DICT_EN)) {
      expect(k.trim().length, k).toBeGreaterThan(0);
      expect(v.trim().length, k).toBeGreaterThan(0);
    }
  });

  it("los patrones conservan todos sus huecos en la traducción", () => {
    for (const [k, v] of Object.entries(DICT_EN)) {
      const holes = (s: string) => (s.match(/\{\d+\}/g) ?? []).sort().join(",");
      if (/\{\d+\}/.test(k)) expect(holes(v), k).toBe(holes(k));
    }
  });
});
