import { describe, expect, it } from "vitest";
import { findSameQuestion, normalizeQuestion } from "@/lib/lab-suggestion";

describe("lab-suggestion: no duplicar preguntas del conocimiento", () => {
  const entries = [
    { id: "1", question: "¿Puedo cambiar o cancelar mi cita?" },
    { id: "2", question: "¿Dónde están ubicados?" },
    { id: "3", question: null },
  ];

  it("normaliza acentos, mayúsculas y signos", () => {
    expect(normalizeQuestion("¿DÓNDE están ubicados?")).toBe("donde estan ubicados");
  });

  it("encuentra la misma pregunta aunque cambie la escritura", () => {
    expect(findSameQuestion(entries, "donde estan ubicados")?.id).toBe("2");
    expect(findSameQuestion(entries, "¿Puedo CAMBIAR o cancelar mi cita")?.id).toBe("1");
  });

  it("una pregunta distinta o vacía no coincide", () => {
    expect(findSameQuestion(entries, "¿Hay reembolsos?")).toBeNull();
    expect(findSameQuestion(entries, "¿¿??")).toBeNull();
  });
});
