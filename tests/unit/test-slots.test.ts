import { describe, expect, it } from "vitest";
import { TEST_SLOTS, normalizeTestSlot, testSlotName, testSlotPhone } from "@/lib/test-slots";

describe("clientes simulados de «Probar agente»", () => {
  it("hay 10 y cada uno tiene su teléfono de 10 dígitos, distinto; el 1 es el de siempre", () => {
    const phones = Array.from({ length: TEST_SLOTS }, (_, i) => testSlotPhone(i + 1));
    expect(new Set(phones).size).toBe(10);
    expect(phones[0]).toBe("0000000000");
    for (const p of phones) expect(p).toMatch(/^\d{10}$/);
  });
  it("un número fuera de rango o raro cae al cliente 1", () => {
    for (const v of [0, 11, -1, 2.5, "x", null, undefined, NaN]) expect(normalizeTestSlot(v)).toBe(1);
    expect(normalizeTestSlot("7")).toBe(7);
  });
  it("nombres distintos por cliente", () => {
    expect(testSlotName(1)).toBe("Prueba del agente");
    expect(testSlotName(3)).toBe("Prueba del agente 3");
  });
});
