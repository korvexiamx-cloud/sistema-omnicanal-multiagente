import { describe, expect, it } from "vitest";
import { OPERATOR_DEFAULTS } from "@/lib/operator";

describe("firma de soporte", () => {
  it("el nombre por defecto del equipo de soporte va en mayúsculas", () => {
    expect(OPERATOR_DEFAULTS.supportLabel).toBe("SOPORTE");
  });
});
