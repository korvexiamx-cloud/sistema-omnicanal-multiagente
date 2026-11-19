import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, model, warmUp } from "./harness";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));

beforeAll(warmUp, 180_000);

/**
 * Atajos de CÓDIGO: lo que el agente resuelve SIN consultar al modelo. Si un atajo deja de dispararse, el modelo es
 * consultado, el guion no tiene respuesta para él y la prueba falla con un mensaje claro.
 */
describe("simulador · atajos sin modelo", () => {
  it("«Gracias» sin pregunta pendiente: ni respuesta ni consulta al modelo", async () => {
    const sim = await createSim();
    await sim.say("¿Qué servicios ofrecen?", model.reply("Hacemos limpiezas y ortodoncia."));
    const r = await sim.say("Gracias");
    expect(r.replies).toEqual([]);
    expect(r.modelCalls).toBe(0);
  });

  it("«Gracias» CON pregunta pendiente (¿te agendo?) sí se contesta con el modelo", async () => {
    const sim = await createSim();
    await sim.say("¿Cuánto tardan en una limpieza?", model.reply("Una hora aproximadamente. ¿Te gustaría agendar?"));
    const r = await sim.say("Ok", model.reply("Perfecto, ¿qué día te acomoda?"));
    expect(r.modelCalls).toBe(1);
    expect(r.text).toContain("qué día");
  });

  it("saludo configurado: sale tal cual, sin modelo", async () => {
    const sim = await createSim({ agent: { greeting: "¡Hola! Soy Karla, de Clínica Sonrisa. ¿En qué te ayudo?" } });
    const r = await sim.say("Hola");
    expect(r.replies).toEqual(["¡Hola! Soy Karla, de Clínica Sonrisa. ¿En qué te ayudo?"]);
    expect(r.modelCalls).toBe(0);
  });

  it("«Hola» justo después de la bienvenida no se contesta otra vez", async () => {
    const sim = await createSim({ agent: { greeting: "¡Hola! ¿En qué te ayudo?" } });
    await sim.say("Hola");
    const r = await sim.say("Hola");
    expect(r.replies).toEqual([]);
    expect(r.modelCalls).toBe(0);
  });

  it("baja explícita: despedida fija, sin modelo, y el agente ya no vuelve a escribir", async () => {
    const sim = await createSim();
    const r = await sim.say("Ya no me escriban por favor");
    expect(r.modelCalls).toBe(0);
    expect(r.text).toMatch(/no te volveremos a escribir/i);
  });

  it("«quiero hablar con una persona»: traspaso por código y el agente calla después", async () => {
    const sim = await createSim();
    const r = await sim.say("Quiero hablar con una persona");
    expect(r.modelCalls).toBe(0);
    expect(r.text).toMatch(/persona del equipo/i);
    expect((await sim.conversation()).handoffAt).not.toBeNull();

    const after = await sim.say("¿Sigues ahí?");
    expect(after.replies).toEqual([]);
    expect(after.modelCalls).toBe(0);
  });
});
