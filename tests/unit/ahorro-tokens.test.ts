import { describe, expect, it } from "vitest";
import { compactHistoryForModel, compactSystemMessage } from "@/server/ai/history-compact";
import {
  detectHoursQuestion,
  detectPaymentQuestion,
  isAcknowledgmentOnly,
  pickPaymentFaq,
  renderHoursAnswer,
} from "@/server/ai/topic-answers";

const CARD = [
  "📦 Producto: Producto Alfa 100 Estándar",
  "💰 Precio: $239,000.00",
  "🏷️ Categoría: Estándar",
  "🔖 Modelo: Modelo 100",
  "🎨 Color: Gris",
  "🏷️ Marca: Marca A",
  "📐 Medidas / peso: 30 x 20 cm",
  "✅ Disponible",
].join("\n");

describe("historial comprimido para el modelo", () => {
  it("una ficha enviada se resume en una línea con nombre y precio", () => {
    const out = compactSystemMessage(`${CARD}\n\nIdeal para ciudad.\n\nTe comparto un Producto Alfa, ¿te gustaría verlo?`);
    expect(out).toContain("[ficha enviada: Producto Alfa 100 Estándar — $239,000.00]");
    expect(out).toContain("Ideal para ciudad.");
    expect(out).toContain("¿te gustaría verlo?");
    expect(out).not.toContain("Medidas");
    expect(out.length).toBeLessThan(CARD.length);
  });

  it("una lista de horarios se resume en cuántos eran", () => {
    const list = [
      "Tengo estos horarios disponibles para Servicio A:",
      "",
      "📅 hoy lunes, 12 de octubre",
      "➡️ 10:00",
      "➡️ 10:30",
      "➡️ 11:00",
      "",
      "📅 mañana martes, 13 de octubre",
      "➡️ 09:00",
      "➡️ 09:30",
      "",
      "Hay más horarios; dime la hora que prefieras.",
    ].join("\n");
    const out = compactSystemMessage(list);
    expect(out).toContain("[5 horarios ofrecidos]");
    expect(out).toContain("Tengo estos horarios disponibles para Servicio A:");
    expect(out).toContain("dime la hora que prefieras");
    expect(out).not.toContain("➡️ 10:30");
  });

  it("una frase normal no se toca", () => {
    const t = "Claro, la limpieza dura una hora. Servicio: se paga en la sucursal.";
    expect(compactSystemMessage(t)).toBe(t);
  });

  it("lo del cliente y el último mensaje del agente van tal cual", () => {
    const msgs = [
      { direction: "in", text: "¿cuánto cuesta el alfa?" },
      { direction: "out", text: CARD },
      { direction: "in", text: "¿y tienen otro?" },
      { direction: "out", text: `${CARD}\n\nEste es otro.` },
    ];
    const out = compactHistoryForModel(msgs);
    expect(out[0]!.text).toBe("¿cuánto cuesta el alfa?");
    expect(out[1]!.text).toContain("[ficha enviada:");
    expect(out[3]!.text).toBe(`${CARD}\n\nEste es otro.`);
  });

  it("no revienta con mensajes sin texto", () => {
    expect(compactHistoryForModel([{ direction: "out", text: null }])).toEqual([{ direction: "out", text: null }]);
  });
});

describe("cortesías: no piden respuesta", () => {
  it.each(["gracias", "Muchas gracias!", "ok", "👍", "perfecto gracias", "ok gracias", "listo"])("%s", (t) => {
    expect(isAcknowledgmentOnly(t)).toBe(true);
  });

  it.each(["gracias, ¿y el precio?", "ok a las 5", "gracias por la info, me interesa la de 3 recámaras", "10:00", ""])(
    "%s sí pide respuesta",
    (t) => {
      expect(isAcknowledgmentOnly(t)).toBe(false);
    }
  );
});

describe("horario de atención por código", () => {
  it.each([
    "¿a qué hora abren?",
    "¿hasta qué hora atienden?",
    "¿qué horario tienen?",
    "¿abren los sábados?",
    "¿están abiertos?",
    "horario de atención",
  ])("%s", (t) => {
    expect(detectHoursQuestion(t)).toBe(true);
  });

  it("si además pide cita o precio, decide el modelo", () => {
    expect(detectHoursQuestion("quiero agendar, ¿a qué hora abren?")).toBe(false);
    expect(detectHoursQuestion("¿cuánto cuesta y a qué hora abren?")).toBe(false);
    expect(detectHoursQuestion("hola buenas tardes")).toBe(false);
  });

  it("arma la respuesta con el resumen del horario", () => {
    expect(renderHoursAnswer("lunes a sábado de 10:00 a 18:00 hrs")).toContain("lunes a sábado de 10:00 a 18:00 hrs");
    expect(renderHoursAnswer(null)).toBeNull();
  });
});

describe("formas de pago desde el Conocimiento", () => {
  it.each(["¿aceptan tarjeta?", "¿puedo pagar en transferencia?", "¿tienen meses sin intereses?", "formas de pago"])("%s", (t) => {
    expect(detectPaymentQuestion(t)).toBe(true);
  });

  it("no toma una pregunta de precio ni de cita por pago", () => {
    expect(detectPaymentQuestion("¿cuánto cuesta?")).toBe(false);
    expect(detectPaymentQuestion("quiero agendar y pagar en efectivo")).toBe(false);
  });

  const qa = (id: string, question: string, answer: string) => ({ id, question, answer });

  it("devuelve la única P/R de pagos", () => {
    const hit = pickPaymentFaq([
      qa("a", "¿Dónde están ubicados?", "Plaza Lázaro, local 13."),
      qa("b", "¿Cuáles son las formas de pago?", "Efectivo y transferencia, el día de la cita."),
    ]);
    expect(hit?.id).toBe("b");
  });

  it("con dos P/R de pago o ninguna, no adivina", () => {
    expect(
      pickPaymentFaq([qa("a", "¿Aceptan tarjeta?", "Sí."), qa("b", "¿Pagan en efectivo?", "Sí.")])
    ).toBeNull();
    expect(pickPaymentFaq([qa("a", "¿Dónde están?", "Aquí.")])).toBeNull();
  });
});
