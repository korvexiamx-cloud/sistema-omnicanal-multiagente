import { describe, expect, it, vi } from "vitest";

// followups.ts importa el chat de IA; aquí solo interesan sus constantes de tope (no se toca la base).
vi.mock("@/lib/ai", () => ({ chatJson: async () => ({ ok: false }) }));

describe("tope de seguimientos: para no caer en spam", () => {
  it("es UN retargeting y UN recordatorio de inactividad por racha de silencio", async () => {
    const { MAX_RETARGETING_PER_STREAK, MAX_INACTIVITY_REMINDERS } = await import("@/server/ai/followups");
    expect(MAX_RETARGETING_PER_STREAK).toBe(1);
    expect(MAX_INACTIVITY_REMINDERS).toBe(1);
  });
});
