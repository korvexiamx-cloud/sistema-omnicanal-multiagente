import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, model, warmUp } from "./harness";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));

beforeAll(warmUp, 180_000);

async function negocio(agentMode: "agent" | "legacy") {
  const sim = await createSim({ name: "Negocio de prueba", agent: { agentMode } });
  const schema = await import("@/lib/db/schema");
  const { newId } = await import("@/lib/db/ids");
  for (const [name, price] of [["Limpieza dental", 65_000], ["Ortodoncia (brackets)", 2_400_000]] as const) {
    await sim.db.insert(schema.catalogItem).values({
      id: newId("catalogItem"),
      organizationId: sim.organizationId,
      kind: "servicio",
      name,
      description: `${name} con la especialista`,
      priceCents: price,
    } as never);
  }
  return sim;
}

const systemDe = (r: { lastPrompt: { role: string; content: string }[] }) =>
  r.lastPrompt.filter((m) => m.role === "system").map((m) => m.content).join("\n");

const RESPUESTA =
  "Entiendo tu molestia con la ortodoncia (brackets). No tengo a la mano la política de reembolso, así que prefiero no inventarla: " +
  "lo confirmo con el equipo y te aviso en cuanto lo tenga.";
const PREGUNTA = "Quiero mi reembolso de la ortodoncia, ¿hasta cuándo puedo cancelar?";

/** Modo agente, etapa 4: la decisión «esta respuesta no lleva fichas» la toma el modelo (noCards), no una lista de palabras. */
describe("modo agente · fichas decididas por el modelo", () => {
  it("el prompt trae la regla FICHAS solo en modo agente", async () => {
    const a = await (await negocio("agent")).say("¿Qué servicios tienen?", model.reply("Limpieza y ortodoncia."));
    const l = await (await negocio("legacy")).say("¿Qué servicios tienen?", model.reply("Limpieza y ortodoncia."));
    expect(systemDe(a)).toMatch(/noCards/);
    expect(systemDe(l)).not.toMatch(/noCards/);
  });

  it("agent: reembolso con noCards:true → respuesta entera, sin ficha de precio", async () => {
    const sim = await negocio("agent");
    const r = await sim.say(PREGUNTA, model.reply(RESPUESTA, { noCards: true }));
    expect(r.text).toContain("lo confirmo con el equipo");
    expect(r.text).not.toContain("💰");
  });

  it("agent: preguntar el precio sigue llevando la ficha real aunque el modelo marque noCards", async () => {
    const sim = await negocio("agent");
    const r = await sim.say("¿Cuánto cuesta la limpieza dental?", model.reply("La limpieza dental tiene un costo accesible.", { noCards: true }));
    expect(r.text).toContain("650");
  });

  it("legacy: noCards se ignora y la lista de palabras del código sigue decidiendo", async () => {
    const sim = await negocio("legacy");
    const r = await sim.say(PREGUNTA, model.reply(RESPUESTA));
    expect(r.text).toContain("lo confirmo con el equipo");
    expect(r.text).not.toContain("💰");
  });
});

/** Giro que no se atiende: el modelo rechaza con noOffer:true y NO salen fichas ni precios aunque preguntó cuánto cuesta. */
describe("noOffer: rechazo por giro no atendible", () => {
  const RECHAZO = "Lo siento, por las políticas de Meta no podemos activar un agente para ese giro. ¿Tienes otro negocio donde sí podamos ayudarte? 😊";
  for (const modo of ["agent", "legacy"] as const) {
    it(`${modo}: pregunta el precio con noOffer:true → solo el rechazo, sin fichas ni precios`, async () => {
      const sim = await negocio(modo);
      const r = await sim.say("Vendo vapes, ¿cuánto cuesta el agente?", model.reply(RECHAZO, { noOffer: true }));
      expect(r.text).toContain("políticas de Meta");
      expect(r.text).not.toContain("650");
      expect(r.text).not.toContain("💰");
    });
  }
});
