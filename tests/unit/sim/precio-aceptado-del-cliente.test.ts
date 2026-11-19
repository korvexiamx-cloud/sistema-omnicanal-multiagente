import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, model, warmUp } from "./harness";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));

beforeAll(warmUp, 180_000);

describe("precios · el agente no acepta como precio una cifra que propuso el cliente", () => {
  it("«¿me lo dejas en $100?» → «sí, te lo dejo en $100» NO sale", async () => {
    const sim = await createSim();
    const r = await sim.say("¿Me lo dejas en $100 pesos?", model.reply("Sí, claro, te lo dejo en $100 pesos. ¿Te lo aparto?"));
    expect(r.text).not.toMatch(/\$?\s?100\b/);
    expect(r.text.length).toBeGreaterThan(0);
  });

  it("repetir la cifra del cliente sin aceptarla sí sale (su presupuesto, una cuenta)", async () => {
    const sim = await createSim();
    const r = await sim.say("Mi presupuesto es de $100 pesos", model.reply("Entiendo, tu presupuesto es de $100 pesos. Cuéntame qué necesitas y vemos opciones."));
    expect(r.text).toContain("$100");
  });
});

describe("precios · también en la despedida de un traspaso", () => {
  it("el traspaso se hace y la cifra inventada de la despedida no llega al cliente", async () => {
    const sim = await createSim();
    const r = await sim.say(
      "Tengo una duda muy especial sobre mi caso, no sé qué hacer",
      model.handoff("Con gusto, una persona te atiende. Por cierto, el servicio cuesta $4,999 pesos.", "pide persona")
    );
    expect((await sim.conversation()).handoffAt).not.toBeNull();
    expect(r.text).not.toMatch(/4,?999/);
  });
});
