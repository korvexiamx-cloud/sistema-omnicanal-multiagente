import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, model, warmUp } from "./harness";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));

beforeAll(warmUp, 180_000);

const systemDe = (r: { lastPrompt: { role: string; content: string }[] }) =>
  r.lastPrompt.filter((m) => m.role === "system").map((m) => m.content).join("\n");

/** Modo agente, etapa 3: «gracias/ok» y el «hola» repetido los decide el modelo (con {"action":"none"}), no un atajo. */
describe("modo agente · cortesías decididas por el modelo", () => {
  it("legacy: «Gracias» sin pregunta pendiente sigue sin consultar al modelo", async () => {
    const sim = await createSim({ agent: { agentMode: "legacy" } });
    await sim.say("¿Qué servicios ofrecen?", model.reply("Hacemos limpiezas y ortodoncia."));
    const r = await sim.say("Gracias");
    expect(r.replies).toEqual([]);
    expect(r.modelCalls).toBe(0);
  });

  it("agent: «Gracias» consulta al modelo, que decide callar con none; el prompt trae la regla de cortesías", async () => {
    const sim = await createSim({ agent: { agentMode: "agent" } });
    await sim.say("¿Qué servicios ofrecen?", model.reply("Hacemos limpiezas y ortodoncia."));
    const r = await sim.say("Gracias", model.none());
    expect(r.modelCalls).toBe(1);
    expect(r.replies).toEqual([]);
    expect(systemDe(r)).toMatch(/CORTESÍAS/);
  });

  it("agent: «Ok» con pregunta pendiente se contesta con el modelo", async () => {
    const sim = await createSim({ agent: { agentMode: "agent" } });
    await sim.say("¿Cuánto tardan en una limpieza?", model.reply("Una hora aproximadamente. ¿Te gustaría agendar?"));
    const r = await sim.say("Ok", model.reply("Perfecto, ¿qué día te acomoda?"));
    expect(r.modelCalls).toBe(1);
    expect(r.text).toContain("qué día");
  });

  it("agent: el saludo configurado del primer «Hola» sigue saliendo tal cual (es texto del negocio)", async () => {
    const sim = await createSim({ agent: { agentMode: "agent", greeting: "¡Hola! Soy Karla. ¿En qué te ayudo?" } });
    const r = await sim.say("Hola");
    expect(r.replies).toEqual(["¡Hola! Soy Karla. ¿En qué te ayudo?"]);
    expect(r.modelCalls).toBe(0);
  });

  it("agent: «Hola» repetido justo tras la bienvenida lo decide el modelo (none)", async () => {
    const sim = await createSim({ agent: { agentMode: "agent", greeting: "¡Hola! ¿En qué te ayudo?" } });
    await sim.say("Hola");
    const r = await sim.say("Hola", model.none());
    expect(r.modelCalls).toBe(1);
    expect(r.replies).toEqual([]);
  });

  it("agent: las barreras duras siguen en código (baja explícita)", async () => {
    const sim = await createSim({ agent: { agentMode: "agent" } });
    const r = await sim.say("Ya no me escriban por favor");
    expect(r.modelCalls).toBe(0);
    expect(r.text).toMatch(/no te volveremos a escribir/i);
  });
});
