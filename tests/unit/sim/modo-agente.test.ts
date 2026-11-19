import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, model, warmUp } from "./harness";
import { GIROS, sembrarGiro } from "./giros10";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));

beforeAll(warmUp, 180_000);

const HORARIO = /➡️ \d{1,2}:\d{2}/;
const g = GIROS.find((x) => x.servicios.length === 1)!;

/**
 * Modo agente (etapa 1: agenda). Con `agentMode: "agent"` los atajos de CÓDIGO de agenda no corren: el modelo decide con
 * offer_slots / book_slot / cancel_booking y el motor sigue validando cada horario. En "legacy" todo sigue como siempre.
 */
describe("modo agente · agenda decidida por el modelo", () => {
  async function negocio(agentMode: "agent" | "legacy") {
    const sim = await createSim({ name: g.negocio, agent: { agentMode } });
    await sembrarGiro(sim, g);
    const schema = await import("@/lib/db/schema");
    const { eq } = await import("drizzle-orm");
    const citas = () => sim.db.select().from(schema.booking).where(eq(schema.booking.organizationId, sim.organizationId));
    return { sim, citas };
  }

  it("legacy: «quiero una cita» lo resuelve el código, sin modelo", async () => {
    const { sim } = await negocio("legacy");
    const r = await sim.say("Quiero una cita");
    expect(r.modelCalls).toBe(0);
    expect(r.text).toMatch(HORARIO);
  });

  it("agent: «quiero una cita» consulta al modelo, que ofrece horarios reales; elegir agenda y cancelar pasa por el modelo", async () => {
    const { sim, citas } = await negocio("agent");
    const a = await sim.say("Quiero una cita", model.action({ action: "offer_slots", service: g.servicios[0]!.nombre }));
    expect(a.modelCalls).toBe(1);
    expect(a.text).toMatch(HORARIO);

    const b = await sim.say("el primero", model.action({ action: "book_slot", startUtc: "por-resolver" }));
    expect(b.modelCalls).toBe(1);
    expect((await citas()).map((c) => c.status)).toEqual(["agendada"]);

    const c = await sim.say("cancela mi cita", model.action({ action: "cancel_booking" }));
    expect(c.modelCalls).toBe(1);
    expect((await citas())[0]!.status).toBe("cancelada");
  });

  it("agent: un horario inventado por el modelo lo rechaza el motor, no se agenda", async () => {
    const { sim, citas } = await negocio("agent");
    await sim.say("Quiero una cita", model.action({ action: "offer_slots", service: g.servicios[0]!.nombre }));
    await sim.say("a las 3am", model.action({ action: "book_slot", startUtc: "2030-01-01T09:00:00.000Z" }));
    expect(await citas()).toEqual([]);
  });

  it("agent: las barreras duras siguen en código (traspaso a una persona, baja)", async () => {
    const { sim } = await negocio("agent");
    const r = await sim.say("Quiero hablar con una persona");
    expect(r.modelCalls).toBe(0);
    expect((await sim.conversation()).handoffAt).not.toBeNull();
  });
});
