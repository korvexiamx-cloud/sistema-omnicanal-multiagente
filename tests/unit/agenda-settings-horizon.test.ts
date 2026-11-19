import { describe, expect, it } from "vitest";
import { LIMITS } from "@/server/agenda/settings";

/**
 * Mario (dueño real) reportó que no podía dejar agendar a más de 60 días:
 * "debería poder agendar a 1 semana, 1 mes tal vez 1 año, pero poder elegir
 * hasta cuándo me pueden agendar". El horizonte es SU elección — este test
 * solo fija que el tope técnico ya no lo bloquea en ~2 meses.
 */
describe("LIMITS.maxDaysAhead", () => {
  it("permite configurar hasta ~1 año, no solo 60 días", () => {
    expect(LIMITS.maxDaysAhead.max).toBeGreaterThanOrEqual(365);
  });

  it("conserva un mínimo de 1 día (no se puede cerrar la agenda por completo)", () => {
    expect(LIMITS.maxDaysAhead.min).toBe(1);
  });
});
