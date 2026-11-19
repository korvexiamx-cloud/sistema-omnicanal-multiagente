import { describe, expect, it } from "vitest";
import { namesExistingBookingPro } from "@/server/ai/pipeline";

describe("namesExistingBookingPro (guardia anti-promesa de profesional)", () => {
  it("mover o cancelar la cita puede nombrar a quien la atiende", () => {
    expect(namesExistingBookingPro({ action: "reschedule_booking", startUtc: "x" }, "Elena", null)).toBe(true);
    expect(namesExistingBookingPro({ action: "cancel_booking" }, "Elena", null)).toBe(true);
  });

  it("un texto que nombra a la persona de la cita actual no es promesa suelta", () => {
    expect(namesExistingBookingPro({ action: "reply", text: "Tu cita es con Elena" }, "Elena", "ELENA")).toBe(true);
  });

  it("nombrar a OTRA persona sí sigue siendo promesa suelta", () => {
    expect(namesExistingBookingPro({ action: "reply", text: "Te atiende Marta" }, "Marta", "Elena")).toBe(false);
    expect(namesExistingBookingPro({ action: "reply", text: "Te atiende Marta" }, "Marta", null)).toBe(false);
  });

  it("un book_slot nuevo nombrando a alguien se sigue vigilando", () => {
    expect(namesExistingBookingPro({ action: "book_slot", startUtc: "x" }, "Elena", null)).toBe(false);
  });
});
