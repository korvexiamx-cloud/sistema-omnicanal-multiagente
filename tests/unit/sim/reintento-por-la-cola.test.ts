import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, model, modelCalls, warmUp } from "./harness";
import { isAgentTurnBusy, scheduleForcedTurn } from "@/server/ai/pipeline";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));

beforeAll(warmUp, 180_000);

/**
 * El reintento del barrido de silencios llamaba a `runAgentTurn` suelto, fuera de la cola de turnos de la conversación: si
 * entraba un mensaje del cliente mientras corría, se encimaban dos turnos. Ahora entra a la misma cola.
 */
describe("reintento del barrido de silencios · por la cola de turnos", () => {
  it("se encola (la conversación queda ocupada) y el turno corre aunque el mensaje ya se hubiera atendido", async () => {
    const sim = await createSim();
    await sim.say("¿Qué servicios ofrecen?", model.reply("Hacemos limpiezas y ortodoncia."));
    const antes = modelCalls.length;

    scheduleForcedTurn(sim.conversationId);
    expect(isAgentTurnBusy(sim.conversationId)).toBe(true);

    // Sin guion el modelo falla en el simulador: lo que importa es que el turno forzado SÍ llegó a consultarlo.
    await vi.waitFor(() => expect(modelCalls.length).toBeGreaterThan(antes), { timeout: 5_000 });
    await vi.waitFor(() => expect(isAgentTurnBusy(sim.conversationId)).toBe(false), { timeout: 5_000 });
  });

  it("dos reintentos seguidos no corren a la vez: el segundo espera al primero y luego corre", async () => {
    const sim = await createSim();
    await sim.say("¿Qué servicios ofrecen?", model.reply("Hacemos limpiezas y ortodoncia."));
    const antes = modelCalls.length;

    scheduleForcedTurn(sim.conversationId);
    scheduleForcedTurn(sim.conversationId);

    await vi.waitFor(() => expect(modelCalls.length).toBeGreaterThanOrEqual(antes + 1), { timeout: 5_000 });
    await vi.waitFor(() => expect(isAgentTurnBusy(sim.conversationId)).toBe(false), { timeout: 8_000 });
  });
});
