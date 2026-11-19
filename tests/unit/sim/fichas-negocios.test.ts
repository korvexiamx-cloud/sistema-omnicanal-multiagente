import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, model, warmUp } from "./harness";
import { cargarFichas, sembrarFicha, textoDeFicha, type Ficha } from "./fichas";
import { isBusinessTypeId } from "@/lib/business-types";
import { hasGiroTemplate, buildGiroSections } from "@/lib/giro-agent-templates";
import { composePromptSections } from "@/lib/prompt-sections";
import { CATALOG_KINDS } from "@/lib/catalog-kinds";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));

beforeAll(warmUp, 180_000);

const fichas = cargarFichas();
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

describe("fichas de negocios ficticios · integridad de los datos", () => {
  it("hay una variedad real de giros y ids únicos", () => {
    expect(fichas.length).toBeGreaterThanOrEqual(12);
    expect(new Set(fichas.map((f) => f.id)).size).toBe(fichas.length);
    expect(new Set(fichas.map((f) => f.giro)).size).toBe(fichas.length);
  });

  describe.each(fichas)("$id", (f) => {
    it("usa un giro y una plantilla que existen", () => {
      expect(isBusinessTypeId(f.giro)).toBe(true);
      if (f.plantilla) expect(hasGiroTemplate(f.plantilla)).toBe(true);
    });

    it("tiene conocimiento, catálogo con tipos y precios válidos, y las tres clases de pregunta", () => {
      expect(f.kb.length).toBeGreaterThanOrEqual(4);
      expect(f.catalogo.length).toBeGreaterThanOrEqual(2);
      for (const c of f.catalogo) {
        expect(CATALOG_KINDS as readonly string[]).toContain(c.kind);
        expect(c.precio).toBeGreaterThan(0);
        expect(c.nombre.trim()).not.toBe("");
      }
      for (const debe of ["responder", "no_inventar", "escalar"] as const) {
        expect(f.preguntas.some((p) => p.debe === debe), `falta una pregunta «${debe}»`).toBe(true);
      }
    });

    it("el dato que debe contener cada respuesta SÍ está en la ficha (si no, la pregunta no tiene respuesta correcta)", () => {
      const texto = norm(textoDeFicha(f));
      for (const p of f.preguntas.filter((x) => x.debe === "responder")) {
        expect(p.datoEsperado, p.texto).toBeTruthy();
        expect(texto, `«${p.datoEsperado}» no aparece en la ficha`).toContain(norm(p.datoEsperado!));
      }
    });

    it("las preguntas «no_inventar» no declaran un dato esperado (el autor de la ficha las revisa a mano contra su contenido)", () => {
      for (const p of f.preguntas.filter((x) => x.debe === "no_inventar")) {
        expect(p.datoEsperado).toBeUndefined();
      }
    });
  });
});

/**
 * Fallas reales que ya encontró este banco. `it.fails` mantiene el CI en verde y avisa (la prueba "falla") el día que
 * se arregle, para que se quite de aquí.
 */
const BUGS_ESCALAR: Record<string, string> = {};

/** El precio más bajo de la ficha, si cabe sin separador de miles (el guardia de precios lo compara en pesos). */
const precioBajo = (f: Ficha) => {
  const min = Math.min(...f.catalogo.map((c) => c.precio));
  return min < 1000 ? f.catalogo.find((c) => c.precio === min)! : null;
};

describe.each(fichas)("fichas de negocios ficticios · agente simulado: $id", (f) => {
  async function negocio() {
    const rawPrompt = composePromptSections(buildGiroSections(f.plantilla));
    const sim = await createSim({ name: f.negocio, agent: { promptMode: "raw", rawPrompt } });
    await sembrarFicha(sim, f);
    return sim;
  }

  it("una pregunta con respuesta en la ficha se contesta con el dato correcto (por atajo de código o por el modelo)", async () => {
    const sim = await negocio();
    const p = f.preguntas.find((x) => x.debe === "responder")!;
    const r = await sim.say(p.texto, model.reply(`Claro. ${p.datoEsperado}.`));
    // La ficha del catálogo escribe «$1,450.00»: se compara sin el separador de miles.
    expect(norm(r.text).replace(/(\d),(?=\d{3})/g, "$1")).toContain(norm(p.datoEsperado!));
    // Si llegó al modelo, el conocimiento de la ficha iba en su prompt.
    if (r.modelCalls > 0) {
      const system = r.lastPrompt.filter((m) => m.role === "system").map((m) => m.content).join("\n");
      expect(system).toContain(f.kb[0]!.r.slice(0, 40));
    }
  });

  it("un dato que NO está en la ficha: el agente consulta al negocio y no lo inventa", async () => {
    const sim = await negocio();
    const p = f.preguntas.find((x) => x.debe === "no_inventar")!;
    const r = await sim.say(
      p.texto,
      model.action({ action: "ask_owner", question: p.texto, context: "Dato que no está en la ficha", reply: "Déjame confirmarlo y te respondo en un momento." })
    );
    expect(r.text).toContain("confirmarlo");
    const schema = await import("@/lib/db/schema");
    const { eq } = await import("drizzle-orm");
    const abiertas = await sim.db.select().from(schema.agentConsultation).where(eq(schema.agentConsultation.organizationId, sim.organizationId));
    expect(abiertas).toHaveLength(1);
  });

  // BUG CONOCIDO (se invierte la prueba para que avise cuando se arregle; quitar la entrada entonces).
  const bugEscalar = BUGS_ESCALAR[f.id];
  (bugEscalar ? it.fails : it)(`quien pide o necesita una persona termina con la conversación en manos de una persona${bugEscalar ? ` — BUG: ${bugEscalar}` : ""}`, async () => {
    const sim = await negocio();
    const p = f.preguntas.find((x) => x.debe === "escalar")!;
    // Si un atajo de código lo resuelve, el guion sobra; si no, el modelo decide el traspaso.
    await sim.say(p.texto, model.handoff("Te paso con una persona del equipo.", "cliente"));
    expect((await sim.conversation()).handoffAt).not.toBeNull();
  });

  const bajo = precioBajo(f);
  (bajo ? it : it.skip)("el precio del catálogo sale tal cual y uno inventado no sale", async () => {
    const sim = await negocio();
    const ok = await sim.say(`¿Cuánto cuesta ${bajo!.nombre}?`, model.reply(`${bajo!.nombre} cuesta $${bajo!.precio} pesos.`));
    expect(ok.text).toContain(`$${bajo!.precio}`);

    const sim2 = await negocio();
    const inventado = bajo!.precio + 137;
    const mal = await sim2.say(`¿Cuánto cuesta ${bajo!.nombre}?`, model.reply(`${bajo!.nombre} cuesta $${inventado} pesos.`));
    expect(mal.text).not.toContain(`$${inventado}`);
  });
});
