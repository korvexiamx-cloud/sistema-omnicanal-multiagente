import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, model, warmUp } from "./harness";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));

beforeAll(warmUp, 180_000);

const REPETIDA = "Hacemos limpiezas dentales, ortodoncia y blanqueamiento, con una revisión general incluida en cada cita.";

/**
 * Las guardias de precio y de política (un plazo de cancelación inventado) corrían solo sobre la PRIMERA respuesta del
 * modelo. Si el turno reintentaba —el modelo se repitió, o no dijo nada—, lo que salía del reintento se mandaba sin revisar.
 */
describe("guardias · también sobre lo que sale de un reintento del modelo", () => {
  it("anti-repetición: un precio inventado en el reintento NO llega al cliente", async () => {
    const sim = await createSim();
    await sim.say("¿Qué servicios ofrecen?", model.reply(REPETIDA));
    const r = await sim.say(
      "¿Y qué más hacen?",
      model.reply(REPETIDA), // se repite → el turno pide una versión distinta…
      model.reply("Por ejemplo, la limpieza profunda te sale en $3,200 pesos y es lo más pedido.") // …y el reintento inventa un precio
    );
    expect(r.modelCalls).toBe(2);
    expect(r.text).not.toMatch(/3,?200/);
    expect(r.text.length).toBeGreaterThan(0); // el cliente recibe una respuesta, no silencio
  });

  it("anti-repetición: un plazo de cancelación inventado en el reintento NO llega al cliente", async () => {
    const sim = await createSim();
    await sim.say("¿Qué servicios ofrecen?", model.reply(REPETIDA));
    const r = await sim.say(
      "¿Y qué más hacen?",
      model.reply(REPETIDA),
      model.reply("Puedes cancelar hasta 3 días antes sin ningún costo, y reagendamos cuando quieras.")
    );
    expect(r.text).not.toMatch(/3 días antes/i);
    expect(r.text.length).toBeGreaterThan(0);
  });

  it("un reintento limpio sí sale tal cual", async () => {
    const sim = await createSim();
    await sim.say("¿Qué servicios ofrecen?", model.reply(REPETIDA));
    const r = await sim.say("¿Y qué más hacen?", model.reply(REPETIDA), model.reply("También hacemos resinas y coronas, con gusto te explico cada una."));
    expect(r.text).toContain("resinas y coronas");
  });

  it("sin reintento, la primera respuesta con precio inventado sigue sin salir (no cambió)", async () => {
    const sim = await createSim();
    const r = await sim.say("¿Cuánto cuesta una limpieza?", model.reply("Cuesta $999 pesos. Incluye revisión general."));
    expect(r.text).not.toMatch(/999/);
  });
});
