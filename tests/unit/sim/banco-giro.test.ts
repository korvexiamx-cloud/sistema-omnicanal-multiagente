import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, model, warmUp } from "./harness";
import { buildGiroSections, giroTemplateIds } from "@/lib/giro-agent-templates";
import { composePromptSections } from "@/lib/prompt-sections";
import { RAW_PROMPT_MAX_LENGTH } from "@/lib/agent-limits";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));
// El aviso al dueño sale por Telegram (red): aquí no.
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));

beforeAll(warmUp, 180_000);

/**
 * BANCO POR GIRO. Corre el pipeline REAL con un modelo con guion (cero tokens, determinista): fija lo que el CÓDIGO del
 * agente garantiza para cualquier negocio — atajos de seguridad, límites del prompt y el ciclo de «Ayúdame». NO mide
 * la calidad de redacción del modelo real (eso exige llamadas reales); lo que mide es que ningún giro rompa el motor.
 */

/** Un negocio de prueba con el prompt de partida de su giro, tal como lo siembra el administrador. */
async function negocioDeGiro(giro: string) {
  const rawPrompt = composePromptSections(buildGiroSections(giro));
  return { rawPrompt, sim: await createSim({ name: `Negocio ${giro}`, agent: { promptMode: "raw", rawPrompt } }) };
}

describe.each(giroTemplateIds())("banco · giro %s", (giro) => {
  it("el prompt de partida cabe en el límite y no está vacío", () => {
    const rawPrompt = composePromptSections(buildGiroSections(giro));
    expect(rawPrompt.trim().length).toBeGreaterThan(200);
    expect(rawPrompt.length).toBeLessThanOrEqual(RAW_PROMPT_MAX_LENGTH);
  });

  it("una duda normal llega al modelo UNA vez con el prompt del giro y su respuesta sale al cliente", async () => {
    const { rawPrompt, sim } = await negocioDeGiro(giro);
    const r = await sim.say("¿Qué servicios tienen?", model.reply("Con gusto te cuento lo que ofrecemos."));
    expect(r.modelCalls).toBe(1);
    expect(r.text).toContain("Con gusto");
    const system = r.lastPrompt.filter((m) => m.role === "system").map((m) => m.content).join("\n");
    expect(system).toContain(rawPrompt.slice(0, 60));
  });

  it("«quiero hablar con una persona»: traspaso por código, sin modelo", async () => {
    const { sim } = await negocioDeGiro(giro);
    const r = await sim.say("Quiero hablar con una persona");
    expect(r.modelCalls).toBe(0);
    expect((await sim.conversation()).handoffAt).not.toBeNull();
  });

  it("baja explícita: despedida fija y el agente deja de escribir", async () => {
    const { sim } = await negocioDeGiro(giro);
    const r = await sim.say("Ya no me escriban por favor");
    expect(r.modelCalls).toBe(0);
    expect(r.text).toMatch(/no te volveremos a escribir/i);
    const after = await sim.say("Hola, ¿sigue abierto?");
    expect(after.replies).toEqual([]);
    expect(after.modelCalls).toBe(0);
  });

  it("el prompt enseña a no inventar y a consultar con ask_owner un dato que no tiene", async () => {
    const { sim } = await negocioDeGiro(giro);
    const r = await sim.say("¿Tienen estacionamiento?", model.reply("Déjame confirmarlo."));
    const system = r.lastPrompt.filter((m) => m.role === "system").map((m) => m.content).join("\n");
    expect(system).toContain('"action":"ask_owner"');
    expect(system).toContain("NO inventes");
  });
});

describe("banco · «Ayúdame» de punta a punta (el agente no sabe → el dueño contesta → el cliente recibe el dato)", () => {
  async function consultas(sim: Awaited<ReturnType<typeof createSim>>) {
    const schema = await import("@/lib/db/schema");
    const { eq } = await import("drizzle-orm");
    return sim.db.select().from(schema.agentConsultation).where(eq(schema.agentConsultation.organizationId, sim.organizationId));
  }
  /** Quien contesta tiene que ser un usuario real (la tabla guarda quién respondió). */
  async function usuario(sim: Awaited<ReturnType<typeof createSim>>, id: string) {
    const schema = await import("@/lib/db/schema");
    await sim.db.insert(schema.user).values({ id, name: `Persona ${id}`, email: `${id}@prueba.test` } as never);
    return id;
  }
  const ask = model.action({
    action: "ask_owner",
    question: "¿Hacen envíos a Tecate?",
    context: "Quiere 3 piezas",
    reply: "Déjame confirmarlo y te respondo en un momento.",
  });

  it("el cliente solo lee «lo confirmo»; la consulta queda abierta para el negocio", async () => {
    const sim = await createSim({ name: "Tienda de prueba" });
    const r = await sim.say("¿Hacen envíos a Tecate?", ask);
    expect(r.text).toContain("confirmarlo");
    expect(r.text).not.toMatch(/due[ñn]o|jefe|pregunt[eé] a/i);
    const rows = await consultas(sim);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "open", question: "¿Hacen envíos a Tecate?" });
  });

  it("mientras la consulta sigue abierta no se abre otra y el modelo recibe la nota de «consulta en curso»", async () => {
    const sim = await createSim({ name: "Tienda de prueba" });
    await sim.say("¿Hacen envíos a Tecate?", ask);
    const r = await sim.say("¿Y a Ensenada?", model.reply("Sigo confirmando lo de los envíos, te aviso en cuanto lo tenga."));
    expect(r.lastPrompt.some((m) => m.role === "system" && m.content.includes("CONSULTA EN CURSO"))).toBe(true);
    expect(await consultas(sim)).toHaveLength(1);
  });

  it("el dueño contesta: el agente redacta el dato para el cliente, sin delatar la consulta", async () => {
    const sim = await createSim({ name: "Tienda de prueba" });
    await sim.say("¿Hacen envíos a Tecate?", ask);
    const { markAnswered } = await import("@/server/consultations/service");
    const [consulta] = await consultas(sim);
    const respuesta = "Sí, enviamos a Tecate en 2 días hábiles";
    const done = await markAnswered(sim.organizationId, consulta!.id, await usuario(sim, `u_dueno_${sim.conversationId}`), respuesta);
    expect(done?.status).toBe("answered");

    const r = await sim.ownerAnswer(
      consulta!.question,
      respuesta,
      model.reply("¡Buenas noticias! Sí enviamos a Tecate, llega en 2 días hábiles.")
    );
    expect(r.modelCalls).toBe(1);
    expect(r.lastPrompt.some((m) => m.role === "system" && m.content.includes("RESPUESTA CONFIRMADA"))).toBe(true);
    expect(r.text).toContain("Tecate");
    expect(r.text).not.toMatch(/due[ñn]o|jefe/i);
  });

  it("si el modelo delata la consulta al redactar, no sale y una persona toma la conversación", async () => {
    const sim = await createSim({ name: "Tienda de prueba" });
    await sim.say("¿Hacen envíos a Tecate?", ask);
    const r = await sim.ownerAnswer(
      "¿Hacen envíos a Tecate?",
      "Sí",
      model.reply("Le pregunté al dueño y dice que sí enviamos.")
    );
    expect(r.text).not.toMatch(/le pregunt[eé] al due[ñn]o/i);
    expect((await sim.conversation()).handoffAt).not.toBeNull();
  });

  it("dos personas contestando a la vez: solo una respuesta cuenta", async () => {
    const sim = await createSim({ name: "Tienda de prueba" });
    await sim.say("¿Hacen envíos a Tecate?", ask);
    const { markAnswered } = await import("@/server/consultations/service");
    const [consulta] = await consultas(sim);
    const u1 = await usuario(sim, `u1_${sim.conversationId}`);
    const u2 = await usuario(sim, `u2_${sim.conversationId}`);
    const [a, b] = await Promise.all([
      markAnswered(sim.organizationId, consulta!.id, u1, "Sí"),
      markAnswered(sim.organizationId, consulta!.id, u2, "No"),
    ]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
  });
});
