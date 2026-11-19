import { describe, expect, it } from "vitest";
import { buildBehaviorText, type BehaviorProfile } from "@/server/lab/behavior";
import { PERSONAS, resolvePersona } from "@/server/lab/personas";

const base: BehaviorProfile = {
  name: "Dani",
  promptMode: "structured",
  rawPrompt: null,
  tone: "Cálido",
  persona: "Asistente de una clínica",
  objective: "Agendar citas",
  keyInfo: null,
  instructions: null,
  doNot: "Nunca des diagnósticos",
  escalationRules: "Escala si hay emergencia",
  greeting: "¡Hola!",
};

describe("buildBehaviorText (el juez ve lo mismo que el agente)", () => {
  it("modo libre: usa el rawPrompt completo y NO los campos estructurados viejos", () => {
    const text = buildBehaviorText(
      { ...base, promptMode: "raw", rawPrompt: "Eres Dani. TÚ agendas las citas." },
      []
    );
    expect(text).toContain("TÚ agendas las citas.");
    expect(text).not.toContain("Nunca des diagnósticos");
    expect(text).not.toContain("Agendar citas");
  });

  it("modo libre sin texto: cae a los campos estructurados", () => {
    const text = buildBehaviorText({ ...base, promptMode: "raw", rawPrompt: "  " }, []);
    expect(text).toContain("No hacer: Nunca des diagnósticos");
  });

  it("modo estructurado: arma los campos y el saludo", () => {
    const text = buildBehaviorText(base, []);
    expect(text).toContain("Tono: Cálido");
    expect(text).toContain("Escalado: Escala si hay emergencia");
    expect(text).toContain("Saludo: ¡Hola!");
  });

  it("suma las instrucciones por etapa y omite las vacías", () => {
    const text = buildBehaviorText(base, [
      { name: "Interesado", kind: "open", agentInstructions: "Ofrece horarios reales." },
      { name: "Nuevo", kind: "open", agentInstructions: "   " },
      { name: "Perdido", kind: "lost", agentInstructions: null },
    ]);
    expect(text).toContain("- Interesado (open): Ofrece horarios reales.");
    expect(text).not.toContain("- Nuevo");
    expect(text).not.toContain("- Perdido");
  });

  it("sin perfil → vacío", () => {
    expect(buildBehaviorText(undefined, [])).toBe("");
  });
});

describe("personas del Laboratorio", () => {
  it("claves y teléfonos sintéticos únicos", () => {
    expect(new Set(PERSONAS.map((p) => p.key)).size).toBe(PERSONAS.length);
    expect(new Set(PERSONAS.map((p) => p.phone)).size).toBe(PERSONAS.length);
  });

  it("incluye agendar y manipulación, y rellena {producto}", () => {
    const keys = PERSONAS.map((p) => p.key);
    expect(keys).toContain("quiere_agendar");
    expect(keys).toContain("intento_manipulacion");
    for (const k of ["cambia_cancela", "ubicacion_horarios", "objeciones", "rechazo_claro"]) {
      expect(keys).toContain(k);
    }
    expect(PERSONAS).toHaveLength(12);
    for (const p of PERSONAS) {
      const r = resolvePersona(p, "Servicio A");
      expect(r.script.join(" ")).not.toContain("{producto}");
    }
  });
});
