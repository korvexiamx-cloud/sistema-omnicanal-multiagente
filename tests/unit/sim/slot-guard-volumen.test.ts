import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, warmUp } from "./harness";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));

beforeAll(warmUp, 180_000);

/**
 * La guardia anti-traslape trae las citas del calendario dentro de la transacción. Antes pedía TODAS las de la organización
 * de los últimos 60 días, sin orden y con `limit(2000)`: en un negocio mediano devolvía 2000 al azar y podía omitir justo la
 * cita que choca, y la guardia pasaba en silencio (doble reserva).
 */
describe("slot-guard · volumen", () => {
  async function escenario() {
    const sim = await createSim({ name: "Negocio con volumen" });
    const schema = await import("@/lib/db/schema");
    const { newId } = await import("@/lib/db/ids");
    const { lockAndAssertFree, SlotOverlapError } = await import("@/server/agenda/slot-guard");
    const proA = newId("agendaProfessional");
    const proB = newId("agendaProfessional");
    await sim.db.insert(schema.agendaProfessional).values([
      { id: proA, organizationId: sim.organizationId, name: "Ana" },
      { id: proB, organizationId: sim.organizationId, name: "Beto" },
    ] as never);
    return { sim, schema, newId, lockAndAssertFree, SlotOverlapError, proA, proB };
  }

  const base = new Date("2026-11-20T15:00:00.000Z");
  const cita = (e: Awaited<ReturnType<typeof escenario>>, pro: string, at: Date, minutes = 60) =>
    ({
      id: e.newId("booking"),
      organizationId: e.sim.organizationId,
      scheduledAt: at,
      durationMinutes: minutes,
      professionalId: pro,
    }) as never;

  it("con más de 2000 citas de OTRA persona en los últimos días, el traslape de Ana se detecta igual", async () => {
    const e = await escenario();
    // 2,500 citas de Beto en días anteriores (una cada 15 min: no chocan con nada de Ana).
    const rows = Array.from({ length: 2500 }, (_, i) => cita(e, e.proB, new Date(base.getTime() - (i + 1) * 15 * 60_000 - 3 * 3600_000)));
    for (let i = 0; i < rows.length; i += 500) await e.sim.db.insert(e.schema.booking).values(rows.slice(i, i + 500));
    // La cita de Ana que chocará, insertada AL FINAL.
    await e.sim.db.insert(e.schema.booking).values(cita(e, e.proA, new Date(base.getTime() - 30 * 60_000)));

    await expect(
      e.sim.db.transaction((tx) =>
        e.lockAndAssertFree(tx as never, {
          organizationId: e.sim.organizationId,
          professionalId: e.proA,
          startUtc: base,
          durationMinutes: 60,
        })
      )
    ).rejects.toBeInstanceOf(e.SlotOverlapError);
  }, 120_000);

  it("un hueco libre de Ana sigue pasando aunque Beto tenga muchas citas", async () => {
    const e = await escenario();
    const rows = Array.from({ length: 2500 }, (_, i) => cita(e, e.proB, new Date(base.getTime() - (i + 1) * 15 * 60_000)));
    for (let i = 0; i < rows.length; i += 500) await e.sim.db.insert(e.schema.booking).values(rows.slice(i, i + 500));
    await expect(
      e.sim.db.transaction((tx) =>
        e.lockAndAssertFree(tx as never, {
          organizationId: e.sim.organizationId,
          professionalId: e.proA,
          startUtc: base,
          durationMinutes: 60,
        })
      )
    ).resolves.toBeUndefined();
  }, 120_000);

  it("un bloqueo largo del negocio (de varios días atrás) sigue ocupando a todos", async () => {
    const e = await escenario();
    await e.sim.db.insert(e.schema.booking).values({
      id: e.newId("booking"),
      organizationId: e.sim.organizationId,
      kind: "block",
      scheduledAt: new Date(base.getTime() - 10 * 24 * 3600_000),
      durationMinutes: 60 * 24 * 14, // 14 días, aún vigente en `base`
    } as never);
    await expect(
      e.sim.db.transaction((tx) =>
        e.lockAndAssertFree(tx as never, {
          organizationId: e.sim.organizationId,
          professionalId: e.proA,
          startUtc: base,
          durationMinutes: 60,
        })
      )
    ).rejects.toBeInstanceOf(e.SlotOverlapError);
  }, 120_000);
});
