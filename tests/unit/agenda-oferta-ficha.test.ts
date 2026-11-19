import { describe, expect, it } from "vitest";
import { offersBooking, PRICE_CARD_LEAD, PRICE_CARD_LEAD_PLAIN } from "@/server/agenda/schedule-intent";

describe("offersBooking · ¿se ofrecen horarios junto a la ficha de precio de este artículo?", () => {
  it("sin ningún artículo marcado «se agenda con cita», todo sigue como siempre: sí se ofrecen", () => {
    expect(offersBooking("cat_1", [])).toBe(true);
  });
  it("con artículos marcados, solo ellos ofrecen horarios", () => {
    expect(offersBooking("cat_1", ["cat_1", "cat_2"])).toBe(true);
    expect(offersBooking("cat_3", ["cat_1", "cat_2"])).toBe(false);
  });
  it("las dos frases son distintas: una ofrece horarios y la otra no", () => {
    expect(PRICE_CARD_LEAD).toContain("horarios");
    expect(PRICE_CARD_LEAD_PLAIN).not.toContain("horarios");
  });
});
