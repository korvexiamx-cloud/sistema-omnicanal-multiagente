import { describe, expect, it } from "vitest";
import {
  EMPTY_SECTIONS,
  composePromptSections,
  parsePromptSections,
  visibleSections,
} from "@/lib/prompt-sections";

describe("prompt por secciones", () => {
  it("arma el formato corto, en orden fijo y sin «===»", () => {
    const p = composePromptSections({
      ...EMPTY_SECTIONS,
      nohacer: "- No inventes precios",
      persona: "Eres Ana, asesora de Casa Sol.",
      objetivo: "Cerrar la venta.",
    });
    expect(p).toBe("IDENTIDAD Y ROL\nEres Ana, asesora de Casa Sol.\n\nOBJETIVO\nCerrar la venta.\n\nNO HACER\n- No inventes precios");
    expect(p).not.toContain("===");
  });

  it("ida y vuelta: lo que arma se vuelve a leer igual", () => {
    const s = {
      ...EMPTY_SECTIONS,
      persona: "Eres Ana, asesora de Casa Sol.\nAyudas a clientes.",
      estilo: "Tono: cercano.\nMáximo 3 líneas.",
      escalado: "Pasa con una persona si hay queja.",
    };
    expect(parsePromptSections(composePromptSections(s))).toEqual(s);
  });

  it("lee el formato anterior y los «=== X ===» a mano, sin perder texto", () => {
    const legacy = [
      "PERSONIFICACIÓN (quién eres y cómo te comportas):\nEres Zoé, asesora del operador.",
      "OBJETIVO PRINCIPAL:\nQue avance al siguiente paso.",
      "Tono: Cercana.",
      "Estilo de respuesta: conversacional, máximo 3 líneas.",
      "=== NO HACER — SEGURIDAD Y PROHIBICIONES ===\n- No des descuentos",
      "Reglas de escalado a humano:\nCuando pida una persona.",
    ].join("\n\n");
    const s = parsePromptSections(legacy);
    expect(s.persona).toBe("Eres Zoé, asesora del operador.");
    expect(s.objetivo).toBe("Que avance al siguiente paso.");
    expect(s.estilo).toContain("Tono: Cercana.");
    expect(s.estilo).toContain("máximo 3 líneas");
    expect(s.nohacer).toBe("- No des descuentos");
    expect(s.escalado).toBe("Cuando pida una persona.");
  });

  it("un prompt escrito a mano sin encabezados se conserva entero", () => {
    const s = parsePromptSections("Eres Kelly, un asistente de gym.\n- precio\n- horario");
    expect(s.extra).toContain("Eres Kelly, un asistente de gym.");
    expect(s.extra).toContain("- horario");
  });

  it("el saludo heredado se conserva con el formato que el sistema reconoce", () => {
    const raw = "IDENTIDAD Y ROL\nEres Ana.\n\nSaludo para conversaciones nuevas: ¡Hola! Soy Ana";
    const s = parsePromptSections(raw);
    expect(s.saludo).toBe("¡Hola! Soy Ana");
    expect(composePromptSections(s)).toContain("Saludo para conversaciones nuevas: ¡Hola! Soy Ana");
    // El saludo ya no se edita en Comportamiento (es un mensaje fijo): se conserva en el texto pero no se lista.
    expect(visibleSections(s).some((d) => d.id === "saludo")).toBe(false);
    expect(visibleSections(EMPTY_SECTIONS).some((d) => d.id === "saludo")).toBe(false);
  });

  it("vacío da secciones vacías y prompt vacío", () => {
    expect(parsePromptSections("")).toEqual(EMPTY_SECTIONS);
    expect(composePromptSections(EMPTY_SECTIONS)).toBe("");
  });
});

import { greetingFromProfile } from "@/server/ai/greeting";

describe("saludo fijo desde Mensajes fijos", () => {
  it("un mensaje propio cuyo título empieza con «Saludo» es el saludo", () => {
    const g = greetingFromProfile({
      rawPrompt: "IDENTIDAD Y ROL\nEres Ana.",
      customMessages: [
        { id: "cm_1", title: "Ubicación", text: "Estamos en…" },
        { id: "cm_2", title: "Saludo: cliente nuevo", text: "¡Hola! Soy Ana 👋" },
      ],
    });
    expect(g).toBe("¡Hola! Soy Ana 👋");
  });

  it("el mensaje fijo «Saludo» gana al campo heredado, y el bloque anterior del prompt sigue funcionando", () => {
    expect(greetingFromProfile({ greeting: "Directo", customMessages: [{ title: "Saludo", text: "otro" }] })).toBe("otro");
    expect(greetingFromProfile({ greeting: "Directo", customMessages: [] })).toBe("Directo");
    expect(greetingFromProfile({ rawPrompt: "OBJETIVO\nX\n\nSaludo para conversaciones nuevas: ¡Hola!" })).toBe("¡Hola!");
    expect(greetingFromProfile({ rawPrompt: "OBJETIVO\nX", customMessages: [] })).toBeNull();
  });
});

describe("títulos alternos al leer un prompt", () => {
  it("reparte en su tarjeta los títulos comunes, también con # o **", () => {
    const s = parsePromptSections(
      "## ROL\nEres Ana.\n\n**MISIÓN**\nCerrar la venta.\n\nREGLAS:\nSolo horario de lunes a viernes.\n\nRESTRICCIONES\n- No inventes precios\n\nESCALADO A HUMANO\nSi hay queja."
    );
    expect(s.persona).toBe("Eres Ana.");
    expect(s.objetivo).toBe("Cerrar la venta.");
    expect(s.extra).toBe("Solo horario de lunes a viernes.");
    expect(s.nohacer).toBe("- No inventes precios");
    expect(s.escalado).toBe("Si hay queja.");
  });

  it("«Tono: cercano» dentro de una sección sigue siendo texto, no un título", () => {
    const s = parsePromptSections("TONO Y ESTILO\nTono: cercano\nMáximo 3 líneas.");
    expect(s.estilo).toBe("Tono: cercano\nMáximo 3 líneas.");
  });
});
