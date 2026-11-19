import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/** El prompt del núcleo (sin giro): antes de decir «no tengo ese dato», volver a buscar, también en seguimientos y otros idiomas. */
describe("regla de buscar antes de decir «no tengo ese dato»", () => {
  it("está en las reglas duras y no menciona ningún giro", () => {
    const src = readFileSync("src/server/ai/prompts.ts", "utf8");
    const i = src.indexOf("ANTES DE DECIR «NO TENGO ESE DATO»");
    expect(i).toBeGreaterThan(0);
    const regla = src.slice(i, i + 640);
    expect(regla).toContain("vuelve a buscar en TODO el conocimiento");
    expect(regla).toContain("otro idioma");
    expect(regla).toContain("seguimiento");
    expect(regla).not.toMatch(/\b(?:dental|dentista|cl[ií]nica|auto|autos|casa|viaje|viajes)\b/i);
  });
});
