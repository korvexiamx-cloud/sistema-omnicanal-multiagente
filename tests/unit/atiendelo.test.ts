import { describe, expect, it } from "vitest";
import { handoffReasonLabel, HANDOFF_REASON_LABEL } from "@/lib/handoff-reasons";
import { returnNote } from "@/server/handoffs/note";
import { clientIsWaiting } from "@/server/handoffs/queue";

describe("Atiéndelo", () => {
  it("cada motivo de handoff tiene etiqueta y uno desconocido no rompe", () => {
    for (const r of ["cliente", "modelo", "hostilidad", "error", "ventana", "manual_reply"]) {
      expect(HANDOFF_REASON_LABEL[r]).toBeTruthy();
    }
    expect(handoffReasonLabel(null)).toBeNull();
    expect(handoffReasonLabel("algo_nuevo")).toBe("Pasó a una persona");
  });

  it("la nota de devolución es interna y pide no repetir lo resuelto", () => {
    const n = returnNote("ya le confirmé el precio");
    expect(n).toContain("ya le confirmé el precio");
    expect(n).toContain("NO se la reveles");
  });

  it("la IA retoma solo si el último mensaje es del cliente y nadie contestó", () => {
    const t = (m: number) => new Date(2026, 0, 1, 12, m);
    expect(clientIsWaiting({ lastInboundAt: t(5), lastOutboundAt: null })).toBe(true);
    expect(clientIsWaiting({ lastInboundAt: t(5), lastOutboundAt: t(1) })).toBe(true);
    expect(clientIsWaiting({ lastInboundAt: t(5), lastOutboundAt: t(9) })).toBe(false);
    expect(clientIsWaiting({ lastInboundAt: null, lastOutboundAt: null })).toBe(false);
  });
});
