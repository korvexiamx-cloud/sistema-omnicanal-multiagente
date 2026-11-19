import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, model, warmUp } from "./harness";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));

beforeAll(warmUp, 180_000);

async function negocio() {
  const sim = await createSim({ name: "Negocio de prueba" });
  const schema = await import("@/lib/db/schema");
  const { newId } = await import("@/lib/db/ids");
  for (const [name, price] of [["Limpieza dental", 65_000], ["Ortodoncia (brackets)", 2_400_000]] as const) {
    await sim.db.insert(schema.catalogItem).values({ id: newId("catalogItem"), organizationId: sim.organizationId, kind: "servicio", name, description: `${name} con la especialista.`, priceCents: price } as never);
  }
  return sim;
}

const LARGA =
  "Entiendo tu molestia con la ortodoncia (brackets). No tengo a la mano la política de reembolso de la ortodoncia (brackets) ni el plazo para cancelar, " +
  "así que prefiero no inventarlo: lo confirmo con el equipo y te aviso en cuanto lo tenga. Mientras tanto, si prefieres, la limpieza dental sigue disponible. ¿Te parece bien?";

/** Reembolso, cancelación, garantía o regateo: la respuesta va entera y sin fichas por nombrar un artículo. */
describe("temas sin fichas", () => {
  it("reembolso: el texto del modelo sale completo, sin recorte por eco de la ficha", async () => {
    const sim = await negocio();
    const r = await sim.say("Quiero mi reembolso de la ortodoncia, ¿hasta cuándo puedo cancelar?", model.reply(LARGA));
    expect(r.text).toContain("no tengo a la mano la política de reembolso".replace("no", "No"));
    expect(r.text).toContain("lo confirmo con el equipo");
  });

  it("regateo: tampoco se cuelan fichas ni se borra la respuesta", async () => {
    const sim = await negocio();
    const respuesta =
      "Entiendo que el precio te parezca alto. No manejamos descuentos generales en la ortodoncia (brackets), pero la valoración es sin compromiso y la limpieza dental es una buena forma de empezar. ¿Quieres que te muestre horarios?";
    const r = await sim.say("Qué caro, tu competencia cobra la mitad. Dame 50% de descuento o me voy", model.reply(respuesta));
    expect(r.text).toContain("No manejamos descuentos generales");
    expect(r.text).not.toContain("💰");
  });
});

describe("temas sin fichas · el modelo las pide por referencia", () => {
  it("reembolso: aunque el modelo pida la ficha (mediaRefs), no se manda y la respuesta queda entera", async () => {
    const sim = await negocio();
    const schema = await import("@/lib/db/schema");
    const items = await sim.db.select({ id: schema.catalogItem.id }).from(schema.catalogItem);
    const r = await sim.say(
      "Quiero mi reembolso de la ortodoncia, ¿hasta cuándo puedo cancelar?",
      model.reply(LARGA, { mediaRefs: items.map((i) => i.id) })
    );
    expect(r.text).not.toContain("💰");
    expect(r.text).toContain("lo confirmo con el equipo");
  });

  it("pero si pregunta el precio, la ficha sigue saliendo", async () => {
    const sim = await negocio();
    const r = await sim.say("¿Cuánto cuesta la ortodoncia?", model.reply("La ortodoncia (brackets) tiene un precio especial. ¿Te agendo?"));
    expect(r.text).toContain("24,000");
  });
});

describe("«precio» suelto", () => {
  it("catálogo chico (2 a 4): se listan todas las opciones con su precio en vez de preguntar de qué", async () => {
    const sim = await negocio();
    const r = await sim.say("precio", model.reply("Con gusto te ayudo 😊 Los costos dependen del tratamiento."));
    expect(r.text).toContain("• Limpieza dental — $650.00");
    expect(r.text).toContain("• Ortodoncia (brackets) — $24,000.00");
    expect(r.text).toContain("¿De cuál quieres más información?");
    expect(r.text).not.toContain("¿De qué servicio o artículo");
  });

  it("catálogo grande (más de 4): sigue preguntando de qué", async () => {
    const sim = await negocio();
    const schema = await import("@/lib/db/schema");
    const { newId } = await import("@/lib/db/ids");
    for (const name of ["Resina", "Endodoncia", "Blanqueamiento"]) {
      await sim.db.insert(schema.catalogItem).values({ id: newId("catalogItem"), organizationId: sim.organizationId, kind: "servicio", name, description: `${name}.`, priceCents: 100_000 } as never);
    }
    const r = await sim.say("precio", model.reply("Con gusto te ayudo 😊 Los costos dependen del tratamiento."));
    expect(r.text).toContain("¿De qué servicio o artículo quieres saber el precio?");
    expect(r.text).not.toContain("Estas son nuestras opciones:");
  });

  it("si el modelo ya preguntó, no se duplica la pregunta", async () => {
    const sim = await negocio();
    const r = await sim.say("precio", model.reply("Con gusto. ¿De cuál servicio te paso el precio?"));
    expect(r.text).not.toContain("¿De qué servicio o artículo");
    expect(r.text).not.toContain("Estas son nuestras opciones:");
  });
});
