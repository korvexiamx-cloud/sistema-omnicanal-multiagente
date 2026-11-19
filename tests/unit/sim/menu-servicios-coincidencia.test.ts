import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, warmUp } from "./harness";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));

beforeAll(warmUp, 180_000);

/**
 * Un negocio con una lista de precios completa (más de 15 servicios): el menú pregunta primero el ÁREA. Pero si el cliente ya
 * dijo qué quiere («una limpieza»), se le muestran los servicios que coinciden y no las áreas. Mismo código para cualquier giro.
 */
const NOMBRES = [
  "Limpieza dental", "Limpieza con flúor", "Limpieza profunda", "Limpieza infantil", "Retiro de brackets con limpieza",
  "Blanqueamiento dental", "Blanqueamiento casero", "Ortodoncia (brackets)", "Consulta de ortodoncia", "Extracción de muelas",
  "Extracción infantil", "Resina dental", "Corona dental", "Valoración dental", "Endodoncia", "Implante dental", "Carillas", "Guarda oclusal",
];

async function clinica() {
  const sim = await createSim({ name: "Clínica de prueba" });
  const schema = await import("@/lib/db/schema");
  const { newId } = await import("@/lib/db/ids");
  const proId = newId("agendaProfessional");
  await sim.db.insert(schema.agendaProfessional).values({ id: proId, organizationId: sim.organizationId, name: "Dra. Mora", specialty: "General" } as never);
  await sim.db.insert(schema.agendaService).values(
    NOMBRES.map((n) => ({ id: newId("agendaService"), organizationId: sim.organizationId, name: n, durationMinutes: 45, professionalIds: [proId] })) as never
  );
  return sim;
}

describe("menú de servicios con una lista de precios completa", () => {
  it("«quiero una limpieza el viernes» muestra las limpiezas, no las áreas", async () => {
    const sim = await clinica();
    const r = await sim.say("Quiero agendar una limpieza el viernes para mi esposa, su cel es 6861234567");
    expect(r.modelCalls).toBe(0);
    expect(r.text).toContain("¿Qué servicio te gustaría agendar?");
    expect(r.text).toContain("Estos coinciden con lo que buscas");
    expect(r.text).toContain("➡️ Limpieza dental");
    expect(r.text).toContain("➡️ Limpieza con flúor");
    expect(r.text).not.toContain("Tenemos servicios en estas áreas");
    // Lo que solo la menciona de pasada no se ofrece primero.
    expect(r.text).not.toContain("Retiro de brackets con limpieza");
  });

  it("contestar «el primero» a ese menú ofrece horarios de la primera opción", async () => {
    const sim = await clinica();
    await sim.say("Quiero agendar una limpieza");
    const r = await sim.say("el primero");
    expect(r.modelCalls).toBe(0);
    expect(r.text).toContain("horarios disponibles para Limpieza dental");
    expect(r.text).toMatch(/➡️ \d{1,2}:\d{2}/);
  });

  it("si no dijo nada reconocible, sigue preguntando el área", async () => {
    const sim = await clinica();
    const r = await sim.say("Quiero agendar una cita");
    expect(r.modelCalls).toBe(0);
    expect(r.text).toContain("Tenemos servicios en estas áreas");
    expect(r.text).not.toContain("Estos coinciden");
  });
});

describe("el día y el teléfono del primer mensaje no se pierden", () => {
  it("con el menú de coincidencias: al elegir, ofrece solo ese día y guarda el teléfono en la ficha", async () => {
    const sim = await clinica();
    await sim.say("Quiero agendar una limpieza el viernes para mi esposa, su cel es 6861234567");
    const r = await sim.say("Limpieza dental");
    expect(r.modelCalls).toBe(0);
    expect(r.text).toMatch(/viernes/i);
    expect(r.text).not.toMatch(/(lunes|martes|mi[eé]rcoles|jueves|s[aá]bado),/i);
    const schema = await import("@/lib/db/schema");
    const rows = await sim.db.select({ ficha: schema.contact.ficha }).from(schema.contact);
    expect(JSON.stringify(rows)).toContain("6861234567");
  });

  it("con el menú de áreas: elegir el servicio también ofrece el día pedido", async () => {
    const sim = await clinica();
    await sim.say("Quiero agendar una cita el viernes");
    const r = await sim.say("Valoración dental");
    expect(r.modelCalls).toBe(0);
    expect(r.text).toMatch(/viernes/i);
  });
});

describe("si se arrepiente con el menú pendiente, no se le repite el menú", () => {
  it("«cancela todo, ya cambié de opinión» no vuelve a mostrar las áreas", async () => {
    const sim = await clinica();
    await sim.say("Quiero agendar una cita");
    let texto = "";
    try {
      const r = await sim.say("No, cancela todo, ya cambié de opinión");
      texto = r.text;
    } catch (e) {
      // Sin guion para el modelo: justo prueba que el atajo del menú NO contestó.
      expect((e as Error).message).toContain("el escenario no le dio guion");
    }
    expect(texto).not.toContain("Tenemos servicios en estas áreas");
  });
});

describe("con horarios ya ofrecidos, pedir OTROS día los re-ofrece por código", () => {
  it("«pásame horarios para el viernes» tras ver horarios no cae al modelo", async () => {
    const sim = await clinica();
    await sim.say("Quiero agendar una limpieza");
    const ofrecidos = await sim.say("el primero");
    expect(ofrecidos.text).toMatch(/➡️ \d{1,2}:\d{2}/);
    const r = await sim.say("Bueno, pásame horarios para el viernes");
    expect(r.modelCalls).toBe(0);
    expect(r.text).toMatch(/horarios/i);
    expect(r.text).not.toContain("No tengo esa información");
  });
});
