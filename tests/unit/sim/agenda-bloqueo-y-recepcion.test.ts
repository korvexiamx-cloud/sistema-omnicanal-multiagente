import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, warmUp } from "./harness";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));

beforeAll(warmUp, 180_000);

describe("agenda · bloqueos y citas de recepción", () => {
  it("un bloqueo puede empezar a la misma hora que una cita; dos bloqueos iguales no", async () => {
    const sim = await createSim({ name: "Bloqueos" });
    const schema = await import("@/lib/db/schema");
    const { newId } = await import("@/lib/db/ids");
    const { createBlock } = await import("@/server/agenda/service");
    const at = new Date("2026-11-20T15:00:00.000Z");
    const contactId = (await sim.conversation()).contactId;
    await sim.db.insert(schema.booking).values({
      id: newId("booking"), organizationId: sim.organizationId, contactId, scheduledAt: at, durationMinutes: 60,
    } as never);

    const b = await createBlock({ organizationId: sim.organizationId, startUtc: at.toISOString(), durationMinutes: 120 });
    expect(b.kind).toBe("block");
    await expect(createBlock({ organizationId: sim.organizationId, startUtc: at.toISOString(), durationMinutes: 30 })).rejects.toMatchObject({ code: "slot_taken" });
  });

  it("no se puede marcar como realizada una cita cancelada", async () => {
    const sim = await createSim({ name: "Cancelada" });
    const schema = await import("@/lib/db/schema");
    const { newId } = await import("@/lib/db/ids");
    const { markBookingStatus } = await import("@/server/agenda/service");
    const contactId = (await sim.conversation()).contactId;
    const id = newId("booking");
    await sim.db.insert(schema.booking).values({
      id, organizationId: sim.organizationId, contactId, scheduledAt: new Date("2026-11-21T15:00:00.000Z"), durationMinutes: 60, status: "cancelada",
    } as never);
    await expect(markBookingStatus({ organizationId: sim.organizationId, bookingId: id, status: "realizada" })).rejects.toMatchObject({ code: "invalid" });
  });
});

describe("agenda · cita de recepción", () => {
  it("se liga a la conversación más reciente del contacto (para recordatorios)", async () => {
    const sim = await createSim({ name: "Recepción" });
    const conv = await sim.conversation();
    const { createSessionBooking } = await import("@/server/agenda/service");
    const slot = new Date(Date.now() + 5 * 86_400_000);
    slot.setUTCHours(17, 0, 0, 0);
    // El horario de la simulación es de lunes a viernes: si cae en fin de semana, la prueba fallaba según el día.
    while (slot.getUTCDay() === 0 || slot.getUTCDay() === 6) slot.setUTCDate(slot.getUTCDate() + 1);
    const r = await createSessionBooking({
      organizationId: sim.organizationId, contactId: conv.contactId, startUtc: slot.toISOString(), source: "manual", requireOffer: false,
    } as never);
    expect(r.booking.conversationId).toBe(conv.id ?? (conv as never as { conversationId: string }).conversationId);
  });
});
