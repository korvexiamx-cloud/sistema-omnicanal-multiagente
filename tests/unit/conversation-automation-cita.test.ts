import { describe, expect, it } from "vitest";
import { conversationAutomation } from "@/lib/conversation-automation";

const base = { aiEnabled: true, handoffAt: null, followupsPausedAt: null, channel: "whatsapp" };

describe("seguimientos y cita próxima", () => {
  it("sin cita, la IA activa deja los seguimientos activos", () => {
    const a = conversationAutomation(base);
    expect(a.followups).toBe(true);
    expect(a.followupsLabel).toBe("Seguim. activos");
  });

  it("con una cita agendada los seguimientos se ven en pausa y la IA sigue activa", () => {
    const a = conversationAutomation({ ...base, nextBookingAt: "2026-10-14T23:00:00.000Z" });
    expect(a.ai).toBe(true);
    expect(a.followups).toBe(false);
    expect(a.followupsLabel).toBe("Seguim. en pausa");
    expect(a.followupsTitle).toContain("cita agendada");
  });

  it("la pausa a mano o la atención humana siguen explicándose con su propio motivo", () => {
    const manual = conversationAutomation({ ...base, followupsPausedAt: "2026-10-01T00:00:00.000Z", nextBookingAt: "2026-10-14T23:00:00.000Z" });
    expect(manual.followupsTitle).toContain("dijo no");
    const human = conversationAutomation({ ...base, handoffAt: "2026-10-01T00:00:00.000Z", nextBookingAt: "2026-10-14T23:00:00.000Z" });
    expect(human.followupsTitle).toContain("atención humana");
  });

  it("por correo no aplica", () => {
    expect(conversationAutomation({ ...base, channel: "email", nextBookingAt: "2026-10-14T23:00:00.000Z" }).followups).toBeNull();
  });
});
