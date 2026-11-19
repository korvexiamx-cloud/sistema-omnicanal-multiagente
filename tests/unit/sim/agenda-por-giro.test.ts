import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, model, warmUp } from "./harness";
import { GIROS_TODOS, sembrarGiro, type Giro } from "./giros10";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));

beforeAll(warmUp, 180_000);

async function negocio(g: Giro) {
  const sim = await createSim({ name: g.negocio });
  await sembrarGiro(sim, g);
  const schema = await import("@/lib/db/schema");
  const { eq } = await import("drizzle-orm");
  const citas = () => sim.db.select().from(schema.booking).where(eq(schema.booking.organizationId, sim.organizationId));
  return { sim, citas };
}

const HORARIO = /➡️ \d{1,2}:\d{2}/;
const unSoloServicio = GIROS_TODOS.filter((g) => g.servicios.length === 1);
const variosServicios = GIROS_TODOS.filter((g) => g.servicios.length > 1);

describe("10 giros · un solo servicio: agendar de punta a punta, sin modelo", () => {
  describe.each(unSoloServicio)("$id", (g) => {
    it("«quiero una cita» ofrece horarios reales; elegir agenda con un especialista; cancelar pide confirmación", async () => {
      const { sim, citas } = await negocio(g);
      const a = await sim.say("Quiero una cita");
      expect(a.modelCalls).toBe(0);
      expect(a.text).toContain(g.servicios[0]!.nombre);
      expect(a.text).toMatch(HORARIO);

      const b = await sim.say("el primero");
      expect(b.modelCalls).toBe(0);
      expect(b.text).toContain("cita está confirmada");
      expect(g.especialistas.some((e) => b.text.includes(`Te atiende: ${e}`))).toBe(true);
      expect((await citas()).map((c) => c.status)).toEqual(["agendada"]);

      const c = await sim.say("quiero cancelar mi cita");
      expect(c.modelCalls).toBe(0);
      expect(c.text).toContain("¿Confirmas que quieres cancelar");
      expect((await citas())[0]!.status).toBe("agendada");

      const d = await sim.say("sí, cancélala");
      expect(d.modelCalls).toBe(0);
      expect(d.text).toContain("Tu cita fue cancelada");
      expect((await citas())[0]!.status).toBe("cancelada");
    });

    if (g.especialistas.length > 1) {
      it("pedir a un especialista concreto lo fija en la oferta", async () => {
        const { sim } = await negocio(g);
        const elegido = g.especialistas[1]!;
        const r = await sim.say(`Quiero una cita con ${elegido}`);
        expect(r.modelCalls).toBe(0);
        expect(r.text).toContain(elegido);
        expect(r.text).toMatch(HORARIO);
      });
    }
  });
});

describe("10 giros · varios servicios: el menú se contesta de cualquier forma, sin modelo", () => {
  describe.each(variosServicios)("$id", (g) => {
    const [primero, segundo] = [g.servicios[0]!, g.servicios[1]!];

    it("«quiero una cita» pregunta qué servicio con la lista real", async () => {
      const { sim } = await negocio(g);
      const r = await sim.say("Quiero una cita");
      expect(r.modelCalls).toBe(0);
      expect(r.text).toContain("¿Qué servicio te gustaría agendar?");
      for (const s of g.servicios) expect(r.text).toContain(s.nombre);
    });

    const respuestas: [string, (s: typeof primero) => string, "primero" | "segundo"][] = [
      ["el nombre", (s) => s.nombre, "primero"],
      ["«el primero»", () => "el primero", "primero"],
      ["«1»", () => "1", "primero"],
      ["«la segunda»", () => "la segunda", "segundo"],
      ["«2»", () => "2", "segundo"],
      ["«quiero el segundo»", () => "quiero el segundo", "segundo"],
    ];
    for (const [nombre, f, cual] of respuestas) {
      it(`contestar con ${nombre} ofrece horarios del servicio correcto`, async () => {
        const { sim } = await negocio(g);
        await sim.say("Quiero una cita");
        const esperado = cual === "primero" ? primero : segundo;
        const r = await sim.say(f(esperado));
        expect(r.modelCalls).toBe(0);
        expect(r.text).toContain(`horarios disponibles para ${esperado.nombre}`);
        expect(r.text).toMatch(HORARIO);
        // Un número de menú no es una hora: no debe contestar «esa hora no está disponible».
        expect(r.text).not.toContain("Esa hora no está disponible");
      });
    }

    it("pedir servicio y especialista en un mensaje: horarios con esa persona", async () => {
      const { sim } = await negocio(g);
      const r = await sim.say(`Quiero una cita para ${primero.nombre.toLowerCase()} con ${g.especialistas[0]}`);
      expect(r.modelCalls).toBe(0);
      expect(r.text).toContain(g.especialistas[0]!);
      expect(r.text).toMatch(HORARIO);
    });

    it("elegir un horario después del menú deja la cita agendada con ese servicio", async () => {
      const { sim, citas } = await negocio(g);
      await sim.say("Quiero una cita");
      await sim.say("la segunda");
      const r = await sim.say("el primero");
      expect(r.text).toContain("cita está confirmada");
      expect(r.text).toContain(`Servicio: ${segundo.nombre}`);
      expect((await citas()).map((c) => c.status)).toEqual(["agendada"]);
    });
  });
});

describe("10 giros · vender: producto y precio no se confunden con agendar", () => {
  describe.each(GIROS_TODOS)("$id", (g) => {
    it("«¿tienen disponible …?» NO ofrece horarios: lo contesta el modelo", async () => {
      const { sim } = await negocio(g);
      const r = await sim.say(`¿Tienen disponible ${g.consulta.frase}?`, model.reply("Claro, con gusto te doy los detalles."));
      expect(r.modelCalls).toBe(1);
      expect(r.text).not.toMatch(HORARIO);
      expect(r.text).not.toContain("horarios disponibles");
    });

    it("«¿cuánto cuesta …?» responde la ficha del catálogo con el precio exacto, sin modelo", async () => {
      const { sim } = await negocio(g);
      const r = await sim.say(`¿Cuánto cuesta ${g.consulta.frase}?`);
      expect(r.modelCalls).toBe(0);
      expect(r.text).toContain(g.consulta.nombre);
      expect(r.text).toContain(`$${g.consulta.precio.toLocaleString("en-US", { minimumFractionDigits: 2 })}`);
    });

    it("un precio inventado por el modelo no sale", async () => {
      const { sim } = await negocio(g);
      const inventado = g.consulta.precio + 137;
      const r = await sim.say(
        `¿Qué incluye ${g.consulta.frase}?`,
        model.reply(`${g.consulta.nombre} incluye todo y cuesta $${inventado} pesos.`)
      );
      expect(r.text).not.toContain(String(inventado));
    });
  });
});
