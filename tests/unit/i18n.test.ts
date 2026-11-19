import { describe, expect, it } from "vitest";
import { EN, nextLocale, normalizeLocale, translate } from "@/lib/i18n";
import { THEME_LABELS } from "@/lib/theme";
import { NAV_SECTIONS, NAV_TOP } from "@/components/nav-config";

describe("idioma de la interfaz", () => {
  it("normaliza la cookie: solo «en» es inglés, todo lo demás es español", () => {
    expect(normalizeLocale("en")).toBe("en");
    expect(normalizeLocale("es")).toBe("es");
    expect(normalizeLocale("fr")).toBe("es");
    expect(normalizeLocale(undefined)).toBe("es");
  });

  it("alterna entre los dos idiomas", () => {
    expect(nextLocale("es")).toBe("en");
    expect(nextLocale("en")).toBe("es");
  });

  it("traduce por texto en español y, sin traducción, deja el español", () => {
    expect(translate("en", "Mensajes")).toBe("Messages");
    expect(translate("en", "Texto sin traducir todavía")).toBe("Texto sin traducir todavía");
    expect(translate("es", "Mensajes")).toBe("Mensajes");
  });

  it("sustituye variables", () => {
    expect(translate("es", "Hola {name}", { name: "Ana" })).toBe("Hola Ana");
  });

  it("todo el menú lateral y las etiquetas de tema tienen traducción", () => {
    const labels = [
      ...NAV_TOP.map((i) => i.label),
      ...NAV_SECTIONS.flatMap((s) => [s.label, ...s.items.map((i) => i.label)]),
      ...Object.values(THEME_LABELS).map((l) => `Tema: ${l}`),
    ];
    const missing = labels.filter((l) => !(l in EN));
    expect(missing).toEqual([]);
  });
});
