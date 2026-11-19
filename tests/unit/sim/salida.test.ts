import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, model, warmUp } from "./harness";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));

beforeAll(warmUp, 180_000);

/** Lo que el cliente RECIBE cuando el modelo se equivoca, falla o se calla. */
describe("simulador · salida hacia el cliente", () => {
  it("una pregunta normal la contesta el modelo y sale tal cual", async () => {
    const sim = await createSim();
    const r = await sim.say("¿Qué servicios ofrecen?", model.reply("Hacemos limpiezas y ortodoncia."));
    expect(r.replies).toEqual(["Hacemos limpiezas y ortodoncia."]);
    expect(r.modelCalls).toBe(1);
  });

  it("el [id:…] interno del modelo nunca llega al cliente", async () => {
    const sim = await createSim();
    const r = await sim.say("¿Tienen blanqueamiento?", model.reply("Sí, te muestro el blanqueamiento [id:abc123] con gusto."));
    expect(r.text).not.toMatch(/\[id:/i);
    expect(r.text).toContain("blanqueamiento");
  });

  it("precio inventado: la cifra no sale", async () => {
    const sim = await createSim();
    const r = await sim.say("¿Cuánto cuesta una limpieza?", model.reply("Cuesta $999 pesos. Incluye revisión general."));
    expect(r.text).not.toMatch(/999/);
  });

  it("precio inventado: si solo queda una pregunta, el cliente recibe el aviso de que una persona confirma el costo", async () => {
    const sim = await createSim();
    const r = await sim.say("¿Cuánto cuesta una limpieza?", model.reply("Cuesta $999 pesos. ¿Quieres agendar?"));
    expect(r.text).not.toMatch(/999/);
    // Antes salía solo «¿Quieres agendar?»: el cliente preguntó el precio y no recibió respuesta ni explicación.
    expect(r.text).toMatch(/confirma una persona/i);
  });

  it("un precio que el cliente escribió sí se puede repetir (presupuesto)", async () => {
    const sim = await createSim();
    const r = await sim.say("Mi presupuesto es de $5,000 pesos", model.reply("Perfecto, con $5,000 pesos podemos trabajar."));
    expect(r.text).toContain("$5,000");
  });

  it("el proveedor devuelve algo inválido: mensaje de disculpa y una persona toma el chat", async () => {
    const sim = await createSim();
    const r = await sim.say("¿Abren el domingo?", { action: "inventada" });
    expect(r.text).toMatch(/problema técnico/i);
    expect((await sim.conversation()).handoffAt).not.toBeNull();
  });

  it("el modelo se queda callado dos veces: nunca silencio, avisa y escala", async () => {
    const sim = await createSim();
    const r = await sim.say("Mmm", model.none(), model.none());
    expect(r.replies.length).toBeGreaterThan(0);
    expect(r.text).toMatch(/alguien del equipo/i);
  });

  it("el modelo pide pasar con una persona: el cliente recibe despedida y el agente calla después", async () => {
    const sim = await createSim();
    const r = await sim.say("Tengo una situación complicada con mi tratamiento", model.handoff("Te paso con una persona.", "caso complejo"));
    expect(r.replies.length).toBeGreaterThan(0);
    expect((await sim.conversation()).handoffAt).not.toBeNull();
    const after = await sim.say("¿Hola?");
    expect(after.replies).toEqual([]);
  });
});
