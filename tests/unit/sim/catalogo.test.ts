import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, model, warmUp } from "./harness";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));

beforeAll(warmUp, 180_000);

async function negocioConCatalogo() {
  const sim = await createSim({ name: "Clínica Sonrisa" });
  const schema = await import("@/lib/db/schema");
  const { newId } = await import("@/lib/db/ids");
  await sim.db.insert(schema.catalogItem).values({
    id: newId("catalogItem"),
    organizationId: sim.organizationId,
    kind: "servicio",
    name: "Limpieza dental",
    description: "Limpieza con ultrasonido y pulido.",
    priceCents: 80_000,
  } as never);
  return sim;
}

describe("simulador · precios con catálogo", () => {
  it("el precio del catálogo sale tal cual", async () => {
    const sim = await negocioConCatalogo();
    const r = await sim.say("¿Cuánto cuesta la limpieza dental?", model.reply("La limpieza dental cuesta $800 pesos."));
    expect(r.text).toContain("$800");
  });

  it("un precio distinto al del catálogo no sale", async () => {
    const sim = await negocioConCatalogo();
    const r = await sim.say("¿Cuánto cuesta la limpieza dental?", model.reply("La limpieza dental cuesta $500 pesos."));
    expect(r.text).not.toContain("$500");
    expect(r.replies.length).toBeGreaterThan(0);
  });
});
