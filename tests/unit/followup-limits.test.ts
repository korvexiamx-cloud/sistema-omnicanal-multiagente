import { describe, expect, it } from "vitest";
import { MAX_INACTIVITY_MINUTES, MAX_RETARGETING_HOURS } from "@/lib/followup-limits";

describe("tope de espera de los seguimientos", () => {
  it("siempre es menos de 24 horas (la ventana de WhatsApp)", () => {
    expect(MAX_RETARGETING_HOURS * 60).toBeLessThan(24 * 60);
    expect(MAX_INACTIVITY_MINUTES).toBeLessThan(24 * 60);
  });

  it("la inactividad llega a 23 h 59 min y el retargeting (horas enteras) a 23 h", () => {
    expect(MAX_INACTIVITY_MINUTES).toBe(1439);
    expect(MAX_RETARGETING_HOURS).toBe(23);
  });
});
