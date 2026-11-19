import { describe, expect, it } from "vitest";
import { exportBundle, parseBundle, type BundleContext } from "@/lib/agent-bundle";
import { RAW_PROMPT_MAX_LENGTH } from "@/lib/agent-limits";

const ctx: BundleContext = {
  profile: {
    name: "Sofía",
    tone: "Cercano y claro",
    responseLength: "normal",
    useEmojis: true,
    rawPrompt: "Eres Sofía, asesora de ventas.\nSiempre pregunta el nombre.",
    retargetingMessage: "¿Sigues interesado?",
    inactivityMessage: null,
  },
  stages: [
    { id: "s1", name: "NUEVO", kind: "open", agentInstructions: "Saluda y pregunta qué busca.", retargetingMessage: null, inactivityMessage: null },
    { id: "s2", name: "INTERESADO", kind: "open", agentInstructions: null, retargetingMessage: null, inactivityMessage: null },
    { id: "s3", name: "CLIENTE", kind: "won", agentInstructions: null, retargetingMessage: null, inactivityMessage: null },
  ],
  fixedMessages: {},
};

describe("exportar / importar el agente", () => {
  it("exportar e importar sin editar no cambia nada (ida y vuelta)", () => {
    const r = parseBundle(exportBundle(ctx), ctx);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.plan.changes).toEqual([]);
      expect(r.plan.stageUpdates).toEqual([]);
      expect(r.plan.profile).toEqual({});
    }
  });

  it("el archivo trae todas las etapas y empieza con su versión", () => {
    const out = exportBundle(ctx);
    expect(out.startsWith("AGENT-BUNDLE v1")).toBe(true);
    for (const s of ctx.stages) expect(out).toContain(`=== ETAPA: ${s.name} ===`);
    expect(out).toContain("=== COMPORTAMIENTO ===");
    expect(out).toContain("=== MENSAJES FIJOS ===");
  });

  it("detecta lo editado: prompt, una etapa y un mensaje fijo", () => {
    const edited = exportBundle(ctx)
      .replace("Siempre pregunta el nombre.", "Siempre pregunta el nombre y la ciudad.")
      .replace("[INSTRUCCIONES]\n\n\n=== ETAPA: CLIENTE", "[INSTRUCCIONES]\nPregunta presupuesto.\n\n=== ETAPA: CLIENTE");
    const r = parseBundle(edited, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.plan.profile.rawPrompt).toContain("y la ciudad");
    expect(r.plan.stageUpdates.map((u) => u.stageName)).toEqual(["INTERESADO"]);
    expect(r.plan.changes.map((c) => c.section)).toEqual(["Comportamiento", "Etapa INTERESADO"]);
  });

  it("es parcial: una sección que falta no se toca", () => {
    const only = "AGENT-BUNDLE v1\n\n=== COMPORTAMIENTO ===\n[NOMBRE]\nLaura\n";
    const r = parseBundle(only, ctx);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.plan.profile).toEqual({ name: "Laura" });
      expect(r.plan.stageUpdates).toEqual([]);
    }
  });

  it("rechaza un archivo sin la versión", () => {
    const r = parseBundle("=== COMPORTAMIENTO ===\n[NOMBRE]\nX", ctx);
    expect(r.ok).toBe(false);
  });

  it("rechaza etapas inexistentes y marcadores desconocidos, con mensajes claros", () => {
    const r = parseBundle(
      "AGENT-BUNDLE v1\n=== ETAPA: INVENTADA ===\n[INSTRUCCIONES]\nx\n=== COMPORTAMIENTO ===\n[COLOR]\nrojo",
      ctx
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.join(" ")).toMatch(/INVENTADA/);
      expect(r.errors.join(" ")).toMatch(/\[COLOR\]/);
    }
  });

  it("valida límites y valores", () => {
    const long = "x".repeat(RAW_PROMPT_MAX_LENGTH + 1);
    const r = parseBundle(
      `AGENT-BUNDLE v1\n=== COMPORTAMIENTO ===\n[LARGO DE RESPUESTA]\nenorme\n[USA EMOJIS]\ntal vez\n[PROMPT]\n${long}`,
      ctx
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.length).toBe(3);
  });

  it("un mensaje fijo igual al predeterminado quita el propio", () => {
    const withOwn: BundleContext = { ...ctx, fixedMessages: { farewell: "Hasta luego, gracias por escribirnos." } };
    const out = exportBundle(withOwn);
    const def = exportBundle(ctx); // texto predeterminado de «farewell»
    const defaultText = /\[farewell\]\n([\s\S]*?)\n\n\[/.exec(def)![1]!;
    const edited = out.replace("Hasta luego, gracias por escribirnos.", defaultText);
    const r = parseBundle(edited, withOwn);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.plan.profile.fixedMessages).toEqual({});
  });
});
