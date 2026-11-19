import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, model, warmUp } from "./harness";
import { checkRateLimit } from "@/lib/rate-limit";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));

beforeAll(warmUp, 180_000);

/** Cada turno del agente puede costar varias llamadas al modelo; el único límite era el del webchat (evadible). */
describe("tope de uso del agente", () => {
  it("una conversación normal contesta sin problema", async () => {
    const sim = await createSim();
    const r = await sim.say("¿Qué servicios ofrecen?", model.reply("Hacemos limpiezas y ortodoncia."));
    expect(r.replies).toEqual(["Hacemos limpiezas y ortodoncia."]);
  });

  it("una conversación que ya agotó su cupo de 10 minutos no consulta al modelo ni contesta", async () => {
    const sim = await createSim();
    // Un script que escribe sin parar: el cupo por defecto (40 turnos) ya se consumió.
    for (let i = 0; i < 40; i++) checkRateLimit(`agent-turns:conv:${sim.conversationId}`, { windowMs: 10 * 60_000, max: 40 });
    const r = await sim.say("¿Qué servicios ofrecen?");
    expect(r.modelCalls).toBe(0);
    expect(r.replies).toEqual([]);
  });

  it("un negocio que agotó su tope diario tampoco consulta al modelo", async () => {
    const sim = await createSim();
    for (let i = 0; i < 5000; i++) checkRateLimit(`agent-turns:org:${sim.organizationId}`, { windowMs: 24 * 3_600_000, max: 5000 });
    const r = await sim.say("Hola, ¿qué hacen?");
    expect(r.modelCalls).toBe(0);
    expect(r.replies).toEqual([]);
  });

  it("el tope de una conversación no afecta a otra del mismo negocio", async () => {
    const a = await createSim();
    for (let i = 0; i < 40; i++) checkRateLimit(`agent-turns:conv:${a.conversationId}`, { windowMs: 10 * 60_000, max: 40 });
    const b = await createSim();
    const r = await b.say("¿Qué servicios ofrecen?", model.reply("Hacemos limpiezas."));
    expect(r.replies).toEqual(["Hacemos limpiezas."]);
  });
});
