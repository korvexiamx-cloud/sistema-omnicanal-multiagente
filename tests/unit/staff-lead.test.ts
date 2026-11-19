import { describe, expect, it } from "vitest";
import { canDropStaffLead } from "@/lib/staff-lead";

const vacio = { amountCents: null, items: 0, paymentLinks: 0, stageKind: "open" as const };

describe("canDropStaffLead", () => {
  it("quita un trato vacío y abierto", () => {
    expect(canDropStaffLead(vacio)).toBe(true);
    expect(canDropStaffLead({ ...vacio, amountCents: 0 })).toBe(true);
  });
  it("conserva el que tiene monto, servicios o cobros", () => {
    expect(canDropStaffLead({ ...vacio, amountCents: 50_000 })).toBe(false);
    expect(canDropStaffLead({ ...vacio, items: 1 })).toBe(false);
    expect(canDropStaffLead({ ...vacio, paymentLinks: 2 })).toBe(false);
  });
  it("conserva uno ya ganado o perdido (tiene historia)", () => {
    expect(canDropStaffLead({ ...vacio, stageKind: "won" })).toBe(false);
    expect(canDropStaffLead({ ...vacio, stageKind: "lost" })).toBe(false);
  });
});
