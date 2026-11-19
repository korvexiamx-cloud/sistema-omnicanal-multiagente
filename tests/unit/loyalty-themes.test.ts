import { describe, expect, it } from "vitest";
import { designSchema, DEFAULT_DESIGN } from "@/lib/loyalty";
import { LOYALTY_THEME_IDS, loyaltyThemeFor } from "@/lib/loyalty-themes";
import { BUSINESS_TYPES } from "@/lib/business-types";

describe("diseño de la tarjeta de lealtad por giro", () => {
  it("sin giro, o con un giro sin tema, es el diseño genérico de fábrica", () => {
    expect(loyaltyThemeFor(null).design).toEqual(DEFAULT_DESIGN);
    expect(loyaltyThemeFor(undefined).businessType).toBeNull();
    expect(loyaltyThemeFor("giro-que-no-existe").design).toEqual(DEFAULT_DESIGN);
  });

  it("todo tema es un diseño válido, con premio en la última casilla", () => {
    for (const id of LOYALTY_THEME_IDS) {
      const t = loyaltyThemeFor(id);
      expect(t.businessType, id).toBe(id);
      expect(designSchema.safeParse(t.design).success, id).toBe(true);
      expect(t.design.rewards.some((r) => r.slot === t.design.slots), id).toBe(true);
      expect(t.icons.length, id).toBeGreaterThan(0);
    }
  });

  it("cada tema apunta a un giro que existe", () => {
    const ids = new Set(BUSINESS_TYPES.map((b) => b.id));
    for (const id of LOYALTY_THEME_IDS) expect(ids.has(id), id).toBe(true);
  });

  it("el dentista usa dientes y el turismo aviones", () => {
    expect(loyaltyThemeFor("dentista").design.stampIcon).toBe("🦷");
    expect(loyaltyThemeFor("turismo").design.stampIcon).toBe("✈️");
  });
});
