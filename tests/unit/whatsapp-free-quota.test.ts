import { describe, expect, it } from "vitest";
import { WA_FREE_SERVICE_QUOTA, monthWindow } from "@/server/whatsapp/free-quota";

describe("monthWindow", () => {
  it("devuelve el mes calendario en UTC", () => {
    const { start, end } = monthWindow(new Date("2026-10-15T12:00:00Z"));
    expect(start.toISOString()).toBe("2026-10-01T00:00:00.000Z");
    expect(end.toISOString()).toBe("2026-11-01T00:00:00.000Z");
  });

  it("cruza el año en diciembre", () => {
    const { start, end } = monthWindow(new Date("2026-12-31T23:59:59Z"));
    expect(start.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(end.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it("la bolsa gratis es de 1,000 respuestas", () => {
    expect(WA_FREE_SERVICE_QUOTA).toBe(1000);
  });
});
