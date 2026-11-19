import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, warmUp } from "./harness";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));

beforeAll(warmUp, 180_000);

/** «¿Aceptan seguro?» sin dato del negocio: contesta el CÓDIGO (sin modelo), honesto; con dato del negocio, decide el modelo. */
describe("pregunta de seguro", () => {
  it("sin nada de seguros en el Conocimiento: respuesta honesta por código, sin llamar al modelo", async () => {
    const sim = await createSim({ name: "Negocio de prueba" });
    const r = await sim.say("Hola, ¿aceptan seguro de EE.UU.?");
    expect(r.modelCalls).toBe(0);
    expect(r.text).toContain("Sobre el seguro");
    expect(r.text).toMatch(/lo confirmo/i);
    expect(r.text).not.toMatch(/s[ií],? aceptamos|no aceptamos/i);
  });

  it("si el Conocimiento ya habla de seguros, no se atraviesa: decide el modelo", async () => {
    const sim = await createSim({ name: "Negocio de prueba" });
    const schema = await import("@/lib/db/schema");
    const { newId } = await import("@/lib/db/ids");
    await sim.db.insert(schema.kbEntry).values({
      id: newId("kbEntry"),
      organizationId: sim.organizationId,
      kind: "qa",
      question: "¿Aceptan seguros?",
      content: "Aceptamos GNP y AXA con reembolso.",
    } as never);
    let r: { text: string; modelCalls: number } | null = null;
    try {
      r = await sim.say("¿Aceptan seguro GNP?");
    } catch (e) {
      // El escenario no tiene guion para el modelo: justo prueba que el atajo NO contestó.
      expect((e as Error).message).toContain("el escenario no le dio guion");
    }
    if (r) expect(r.text).not.toContain("Sobre el seguro");
  });
});
