import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createSim, warmUp } from "./harness";

/**
 * Carreras que PGlite (una sola conexión) NO puede ver: peticiones simultáneas contra los candados del servidor.
 * Solo corren con un Postgres real: `SIM_PG_URL=postgresql://usuario:clave@host:5432/postgres pnpm test` (en CI lo da el
 * servicio de Postgres). Sin esa variable se saltan.
 */
const REAL = Boolean(process.env.SIM_PG_URL);

const fake = vi.hoisted(() => ({ created: 0, seq: 0 }));

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));
vi.mock("@/server/payments/providers", async (orig) => {
  const original = (await orig()) as Record<string, unknown>;
  return {
    ...original,
    resolveProvider: async () => "stripe",
    getAdapter: () => ({
      isConnected: async () => true,
      isPaid: async () => false,
      deactivate: async () => undefined,
      createLink: async () => {
        // Una pausa para que la segunda petición llegue mientras la primera aún no guarda su link.
        await new Promise((r) => setTimeout(r, 150));
        const n = ++fake.seq;
        fake.created++;
        return { externalId: `ext_c_${n}`, url: `https://pago.test/c${n}` };
      },
    }),
  };
});

beforeAll(warmUp, 180_000);
beforeEach(() => {
  fake.created = 0;
});

describe.skipIf(!REAL)("Postgres real · carreras", () => {
  it("dos cobros idénticos SIMULTÁNEOS crean un solo link", async () => {
    const sim = await createSim({ name: "Carrera de cobros" });
    const schema = await import("@/lib/db/schema");
    const { newId } = await import("@/lib/db/ids");
    const { eq } = await import("drizzle-orm");
    const conv = await sim.conversation();
    const [stage] = await sim.db.select({ id: schema.pipelineStage.id }).from(schema.pipelineStage).where(eq(schema.pipelineStage.organizationId, sim.organizationId)).limit(1);
    const leadId = newId("lead");
    await sim.db.insert(schema.lead).values({ id: leadId, organizationId: sim.organizationId, contactId: conv.contactId, stageId: stage!.id } as never);

    const { sendPaymentLink } = await import("@/server/payments/links");
    const cobrar = () =>
      sendPaymentLink({ organizationId: sim.organizationId, conversationId: sim.conversationId, leadId, amountCents: 80_000, currency: "MXN", description: "Servicio" } as never);
    const [a, b] = await Promise.all([cobrar(), cobrar()]);

    expect(a.ok && b.ok).toBe(true);
    expect((a as { url: string }).url).toBe((b as { url: string }).url);
    expect(fake.created).toBe(1);
    const rows = await sim.db.select().from(schema.paymentLink).where(eq(schema.paymentLink.organizationId, sim.organizationId));
    expect(rows).toHaveLength(1);
  });

  it("dos citas que se traslapan, reservadas a la vez, no pasan las dos", async () => {
    const sim = await createSim({ name: "Carrera de citas" });
    const schema = await import("@/lib/db/schema");
    const { newId } = await import("@/lib/db/ids");
    const { lockAndAssertFree, SlotOverlapError } = await import("@/server/agenda/slot-guard");
    const contactId = (await sim.conversation()).contactId;
    const pro = newId("agendaProfessional");
    await sim.db.insert(schema.agendaProfessional).values({ id: pro, organizationId: sim.organizationId, name: "Ana" } as never);

    const base = new Date("2026-12-10T16:00:00.000Z");
    const reservar = (offsetMin: number) =>
      sim.db.transaction(async (tx) => {
        const start = new Date(base.getTime() + offsetMin * 60_000);
        await lockAndAssertFree(tx as never, { organizationId: sim.organizationId, professionalId: pro, startUtc: start, durationMinutes: 60 });
        // Pausa dentro de la transacción: sin el candado, la otra ya habría leído "libre".
        await new Promise((r) => setTimeout(r, 200));
        await tx.insert(schema.booking).values({
          id: newId("booking"), organizationId: sim.organizationId, contactId, professionalId: pro, scheduledAt: start, durationMinutes: 60,
        } as never);
      });

    // 16:00–17:00 y 16:30–17:30: horas distintas (el índice único NO las detiene), pero se traslapan.
    const results = await Promise.allSettled([reservar(0), reservar(30)]);
    const ok = results.filter((r) => r.status === "fulfilled").length;
    const rejected = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(ok).toBe(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toBeInstanceOf(SlotOverlapError);
  });
});
