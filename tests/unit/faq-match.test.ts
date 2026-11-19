import { describe, expect, it } from "vitest";
import { matchFaq } from "@/server/ai/faq-match";

const kb = [
  { id: "k1", question: "¿Cuál es el horario de atención?", answer: "Lunes a viernes de 9 a 18 h." },
  { id: "k2", question: "¿Aceptan tarjeta de crédito?", answer: "Sí, todas las tarjetas." },
  { id: "k3", question: "¿Cuánto dura el servicio A?", answer: "45 minutos." },
  { id: "k4", question: "¿Cuánto cuesta el servicio A?", answer: "$600." },
  { id: "k5", question: "¿Dónde están ubicados?", answer: "Av. Reforma 123." },
];

describe("matchFaq", () => {
  it("pregunta casi idéntica → esa respuesta", () => {
    expect(matchFaq("¿Cuál es su horario de atención?", kb)?.id).toBe("k1");
    expect(matchFaq("aceptan tarjeta de credito?", kb)?.id).toBe("k2");
    expect(matchFaq("Hola buenas tardes, cuánto dura el servicio A", kb)?.id).toBe("k3");
  });
  it("distingue preguntas parecidas por la palabra que importa", () => {
    expect(matchFaq("¿cuánto cuesta el servicio A?", kb)?.id).toBe("k4");
  });
  it("un dato de más ya no coincide: lo contesta el modelo", () => {
    expect(matchFaq("¿Cuál es el horario de atención los sábados en la tarde?", kb)).toBeNull();
    expect(matchFaq("¿aceptan tarjeta de crédito de otro país?", kb)).toBeNull();
  });
  it("una palabra suelta o un mensaje que pide hacer algo no cuenta", () => {
    expect(matchFaq("horario", kb)).toBeNull();
    expect(matchFaq("quiero agendar, ¿cuál es el horario de atención?", kb)).toBeNull();
    expect(matchFaq("tengo una queja del horario de atención", kb)).toBeNull();
    expect(matchFaq("quiero hablar con un humano", kb)).toBeNull();
  });
  it("ambigua entre dos entradas casi iguales → null", () => {
    const dup = [
      { id: "a", question: "¿Cuál es el horario de atención?", answer: "A" },
      { id: "b", question: "¿Cuál es el horario de atención de sucursal?", answer: "B" },
    ];
    expect(matchFaq("¿cuál es el horario de atención?", dup)?.id).toBe("a");
    const same = [
      { id: "a", question: "¿Cuál es el horario de atención?", answer: "A" },
      { id: "b", question: "Horario de atención ¿cuál es?", answer: "B" },
    ];
    expect(matchFaq("¿cuál es el horario de atención?", same)).toBeNull();
  });
  it("sin entradas con pregunta y respuesta → null", () => {
    expect(matchFaq("¿Cuál es el horario de atención?", [{ id: "x", question: "¿Cuál es el horario de atención?", answer: "" }])).toBeNull();
    expect(matchFaq("", kb)).toBeNull();
    expect(matchFaq(null, kb)).toBeNull();
  });
});

describe("matchFaq: lo que el cliente dice más corto que la pregunta guardada", () => {
  const entries = [
    { id: "a", question: "Quiero pagar con transferencia, ¿a qué cuenta? ¿Me pasas los datos para transferir?", answer: "Te paso los datos." },
    { id: "b", question: "¿Cuál es el horario de atención?", answer: "L-S 10 a 18." },
    { id: "c", question: "¿Cuál es el precio del servicio A para niños?", answer: "Para niños $650." },
  ];
  it("todas sus palabras están en la pregunta guardada → esa respuesta", () => {
    expect(matchFaq("quiero pagar por transferencia, a qué cuenta?", entries)?.id).toBe("a");
  });
  it("con 2 palabras no se asume (precio limpieza podría ser de cualquiera)", () => {
    expect(matchFaq("precio limpieza", entries)).toBeNull();
  });
  it("si trae una palabra que la guardada no tiene, no coincide por contención", () => {
    expect(matchFaq("pagar transferencia cuenta sábados", entries)?.id).not.toBe("a");
  });
});
