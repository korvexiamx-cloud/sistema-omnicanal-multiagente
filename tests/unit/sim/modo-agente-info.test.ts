import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, model, warmUp } from "./harness";
import { cargarFichas, sembrarFicha } from "./fichas";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));

beforeAll(warmUp, 180_000);

const original = { AGENDA: process.env.AGENDA, CATALOGO: process.env.CATALOGO };
afterEach(() => {
  process.env.AGENDA = original.AGENDA;
  process.env.CATALOGO = original.CATALOGO;
});

const systemDe = (r: { lastPrompt: { role: string; content: string }[] }) =>
  r.lastPrompt.filter((m) => m.role === "system").map((m) => m.content).join("\n");

async function negocio(agentMode: "agent" | "legacy", conServicio: boolean) {
  Object.assign(process.env, { AGENDA: "on", CATALOGO: "on" });
  const f = cargarFichas().find((x) => x.id === "dentista-sonrisa-norte")!;
  const sim = await createSim({ name: f.negocio, agent: { agentMode } });
  await sembrarFicha(sim, f);
  if (conServicio) {
    const schema = await import("@/lib/db/schema");
    const { newId } = await import("@/lib/db/ids");
    await sim.db.insert(schema.agendaService).values({
      id: newId("agendaService"),
      organizationId: sim.organizationId,
      name: "Limpieza dental",
      durationMinutes: 60,
    } as never);
  }
  return sim;
}

/**
 * Modo agente, etapa 2: horario, ubicación, equipo y servicios los contesta el modelo con datos reales, no un atajo.
 * (La respuesta literal de una pregunta frecuente que el negocio escribió SÍ sigue saliendo sin modelo: es su texto, no una inferencia.)
 */
describe("modo agente · información directa decidida por el modelo", () => {
  it("legacy: «¿a qué hora abren?» sigue saliendo por código, sin modelo", async () => {
    const sim = await negocio("legacy", true);
    const r = await sim.say("¿A qué hora abren?");
    expect(r.modelCalls).toBe(0);
    expect(r.text).toMatch(/horario de atención/i);
  });

  it("agent: «¿a qué hora abren?» pasa al modelo y el prompt lleva el horario real de la agenda", async () => {
    const sim = await negocio("agent", true);
    const r = await sim.say("¿A qué hora abren?", model.reply("Abrimos de lunes a viernes. 🕒"));
    expect(r.modelCalls).toBe(1);
    expect(systemDe(r)).toMatch(/HORARIO DE ATENCIÓN/);
  });

  it("agent: agenda sin configurar no inventa horario por omisión en el prompt", async () => {
    const sim = await negocio("agent", false);
    const r = await sim.say("¿A qué hora abren?", model.reply("Te confirmo el horario en un momento."));
    expect(r.modelCalls).toBe(1);
    expect(systemDe(r)).not.toMatch(/HORARIO DE ATENCIÓN/);
  });

  it("agent: «¿quién atiende?» y «¿qué servicios ofrecen?» pasan al modelo", async () => {
    const sim = await negocio("agent", true);
    const a = await sim.say("¿Quién atiende?", model.reply("Te atiende nuestro equipo de odontólogos."));
    expect(a.modelCalls).toBe(1);
    const b = await sim.say("¿Qué servicios ofrecen?", model.reply("Limpieza, ortodoncia y más."));
    expect(b.modelCalls).toBe(1);
  });
});
