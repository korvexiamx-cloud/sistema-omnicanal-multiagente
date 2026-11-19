import { describe, expect, it } from "vitest";
import { cleanNotes, isRedundantNote } from "@/lib/lead-note";

const names = ["Servicio B", "Servicio A"];

describe("isRedundantNote", () => {
  it("descarta una nota que solo nombra el servicio", () => {
    expect(isRedundantNote("servicio B", null, names)).toBe(true);
    expect(isRedundantNote("Interesado en servicio B", null, names)).toBe(true);
    expect(isRedundantNote("[IA] Quiere servicio A", null, names)).toBe(true);
  });

  it("conserva datos útiles de la persona", () => {
    expect(isRedundantNote("Le da miedo el especialista, prefiere horario de tarde", null, names)).toBe(false);
    expect(isRedundantNote("Interesado en servicio B antes de su boda en diciembre", null, names)).toBe(false);
  });

  it("no repite lo que ya está en las notas", () => {
    const existing = "[IA] Prefiere horario de tarde y le da miedo el especialista";
    expect(isRedundantNote("prefiere horario de tarde", existing, [])).toBe(true);
    expect(isRedundantNote("Tiene alergia a la penicilina", existing, [])).toBe(false);
  });

  it("descarta lo vacío", () => {
    expect(isRedundantNote("  ...  ", null, names)).toBe(true);
  });
});

describe("notas que repiten lo que ya guarda el sistema", () => {
  const facts = ["Dena", "giro", "cuidado de niños"];

  it("descarta lo que repite el nombre o la Ficha", () => {
    expect(isRedundantNote("Giro: cuidar niños", null, [], facts)).toBe(true);
    expect(isRedundantNote("Nombre del contacto: Dena", null, [], facts)).toBe(true);
    expect(isRedundantNote("nombre: Dena, giro: cuidado de niños", null, [], facts)).toBe(true);
  });

  it("descarta los acuses de recibo", () => {
    expect(isRedundantNote("Respondió 'Ok' al preguntar por canales", null, [], [])).toBe(true);
  });

  it("conserva un dato nuevo aunque mencione el giro", () => {
    expect(isRedundantNote("Cuida niños en su casa y busca atender a padres de familia", null, [], facts)).toBe(false);
  });
});

describe("cleanNotes", () => {
  it("quita las líneas [IA] que no aportan y respeta las escritas por una persona", () => {
    const notes = [
      "[IA] Giro: cuidar niños",
      "[IA] Respondió 'Ok' al preguntar por canales",
      "[IA] Nombre del contacto: Dena",
      "[IA] nombre: Dena, giro: cuidado de niños",
      "Llamar el viernes",
      "[IA] Prefiere atención por la tarde",
    ].join("\n");
    expect(cleanNotes(notes, [], ["Dena", "giro", "cuidado de niños"])).toBe(
      "Llamar el viernes\n[IA] Prefiere atención por la tarde"
    );
  });

  it("devuelve null si no queda nada", () => {
    expect(cleanNotes("[IA] Respondió 'Ok'", [], [])).toBeNull();
  });
});
