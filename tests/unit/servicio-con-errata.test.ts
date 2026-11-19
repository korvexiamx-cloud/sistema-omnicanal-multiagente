import { describe, expect, it } from "vitest";
import { mentionedInTexts, mentionedName } from "@/server/agenda/schedule-intent";

const servicios = ["Limpieza dental", "Blanqueamiento dental", "Ortodoncia (brackets)", "Consulta general"];

describe("mentionedName con una errata (solo si se pide)", () => {
  it("sin la opción se comporta como siempre: la errata no reconoce nada", () => {
    expect(mentionedName(servicios, "kiero una limpiesa")).toBeNull();
  });

  it("con la opción reconoce una letra cambiada, de más, de menos o intercambiada", () => {
    const opts = { typos: true };
    expect(mentionedName(servicios, "kiero una limpiesa", opts)).toBe("Limpieza dental");
    expect(mentionedName(servicios, "quiero una limpeiza", opts)).toBe("Limpieza dental");
    expect(mentionedName(servicios, "quiero una limpieza dental", opts)).toBe("Limpieza dental");
    expect(mentionedName(servicios, "necesito ortodonsia", opts)).toBe("Ortodoncia (brackets)");
    expect(mentionedName(servicios, "un blanqueamiento", opts)).toBe("Blanqueamiento dental");
  });

  it("el nombre exacto sigue ganando", () => {
    expect(mentionedName(servicios, "quiero limpieza", { typos: true })).toBe("Limpieza dental");
  });

  it("si dos servicios empiezan igual, es ambiguo y no elige ninguno", () => {
    const dos = ["Limpieza dental", "Limpieza profunda"];
    expect(mentionedName(dos, "kiero una limpiesa", { typos: true })).toBeNull();
  });

  it("no confunde palabras distintas ni cortas", () => {
    const opts = { typos: true };
    expect(mentionedName(servicios, "kiero una cita para mañana", opts)).toBeNull();
    expect(mentionedName(servicios, "si confirmamela", opts)).toBeNull();
    expect(mentionedName(servicios, "a las 3", opts)).toBeNull();
    expect(mentionedName(servicios, "mañana por favor", opts)).toBeNull();
  });
});

describe("mentionedInTexts con una errata", () => {
  it("toma el servicio de un mensaje anterior aunque estuviera mal escrito", () => {
    const textos = ["si confirmamela", "mañana a las 3", "kiero una limpiesa"];
    expect(mentionedInTexts(servicios, textos, { typos: true })).toBe("Limpieza dental");
    expect(mentionedInTexts(servicios, textos)).toBeNull();
  });
});
