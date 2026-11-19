import { describe, expect, it } from "vitest";
import {
  fillFollowupVariables,
  followupTopic,
  pendingQuestion,
  renderConversationMemory,
  shownItemNames,
} from "@/server/ai/memory";

describe("memoria de la conversación", () => {
  it("junta Ficha, notas, etapa, lo mostrado y la pregunta pendiente", () => {
    const text = renderConversationMemory({
      firstName: "Mario",
      ficha: { ciudad: "Ciudad A", presupuesto: 3000000, motivo: "molestia con el producto" },
      notes: "[IA] Prefiere por la tarde\n[IA] Viene con su niño",
      stageName: "INTERESADO",
      shown: ["Producto Alfa 100", "Producto Beta 200"],
      pendingQuestion: "¿Te gustaría agendar una visita?",
      earlierClientTexts: ["hola busco una casa", "algo de unos 3 millones"],
    })!;
    expect(text).toContain("MEMORIA DE ESTA CONVERSACIÓN");
    expect(text).toContain("Mario");
    expect(text).toContain("ciudad: Ciudad A");
    expect(text).toContain("presupuesto: 3000000");
    expect(text).toContain("Prefiere por la tarde");
    expect(text).toContain("INTERESADO");
    expect(text).toContain("Producto Alfa 100");
    expect(text).toContain("¿Te gustaría agendar una visita?");
    expect(text).toContain("algo de unos 3 millones");
  });

  it("con cita vigente lo dice y prohíbe volver a ofrecer horarios", () => {
    const text = renderConversationMemory({
      booking: { label: "lun 12 oct, 17:00", serviceName: "Servicio A", professionalName: "Marta" },
    })!;
    expect(text).toContain("TIENE UNA CITA AGENDADA");
    expect(text).toContain("17:00");
    expect(text).toContain("No le ofrezcas horarios");
  });

  it("horarios ofrecidos sin elegir", () => {
    const text = renderConversationMemory({ pendingSlots: { count: 12, first: "hoy 10:00" } })!;
    expect(text).toContain("12 horarios");
    expect(text).toContain("NO ha elegido");
  });

  it("sin nada que recordar devuelve null", () => {
    expect(renderConversationMemory({})).toBeNull();
    expect(renderConversationMemory({ ficha: {}, notes: "", shown: [] })).toBeNull();
  });

  it("no pasa del tope aunque haya mucho", () => {
    const big = renderConversationMemory({
      ficha: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`dato_${i}`, "x".repeat(100)])),
      earlierClientTexts: Array.from({ length: 80 }, (_, i) => `mensaje antiguo número ${i} `.repeat(6)),
      notes: Array.from({ length: 30 }, (_, i) => `[IA] nota ${i} ${"y".repeat(80)}`).join("\n"),
    })!;
    expect(big.length).toBeLessThanOrEqual(1900);
  });

  it("no filtra claves sensibles de la Ficha", () => {
    const text = renderConversationMemory({ ficha: { ciudad: "Ciudad A", token: "abc123", password: "x" } })!;
    expect(text).toContain("Ciudad A");
    expect(text).not.toContain("abc123");
  });
});

describe("pregunta pendiente", () => {
  it("la última pregunta del agente que el cliente no ha contestado", () => {
    expect(
      pendingQuestion([
        { direction: "in", text: "Quiero una casa económica" },
        { direction: "out", text: "Claro, hay opciones. ¿Tienes un presupuesto en mente?" },
      ])
    ).toBe("¿Tienes un presupuesto en mente?");
  });

  it("si lo último fue del cliente, no hay pendiente", () => {
    expect(
      pendingQuestion([
        { direction: "out", text: "¿Qué día te acomoda?" },
        { direction: "in", text: "el viernes" },
      ])
    ).toBeNull();
  });

  it("ignora las líneas de una lista de horarios", () => {
    expect(
      pendingQuestion([{ direction: "out", text: "Tengo estos horarios:\n➡️ 10:00\n➡️ 11:00" }])
    ).toBeNull();
  });
});

describe("lo que ya se le mostró", () => {
  it("saca los nombres de las fichas enviadas", () => {
    const names = shownItemNames([
      "📦 Producto: Producto Alfa 100\n💰 Precio: $239,000.00",
      "Te recomiendo este.\n\n📦 Producto: Producto Beta 200\n💰 Precio: $1,850,000.00",
      "Hola, ¿en qué te ayudo?",
    ]);
    expect(names).toEqual(["Producto Alfa 100", "Producto Beta 200"]);
  });
});

describe("seguimiento fijo con {tema} y {nombre}", () => {
  it("llena las variables con lo que de verdad se habló", () => {
    const topic = followupTopic({ shown: ["Producto Alfa 100"], ficha: {} });
    expect(topic).toBe("Producto Alfa 100");
    expect(fillFollowupVariables("¡Hola {nombre}! ¿Sigues interesado en {tema}?", { topic, firstName: "Ana" })).toBe(
      "¡Hola Ana! ¿Sigues interesado en Producto Alfa 100?"
    );
  });

  it("sin tema, la frase queda limpia (no «con .»)", () => {
    expect(fillFollowupVariables("Con gusto te sigo ayudando con {tema}.", { topic: null, firstName: null })).toBe(
      "Con gusto te sigo ayudando."
    );
  });

  it("sin nombre no deja «Hola ,»", () => {
    expect(fillFollowupVariables("¡Hola {nombre}! ¿Seguimos?", { topic: null, firstName: null })).toBe("¡Hola! ¿Seguimos?");
  });

  it("un texto sin variables no se toca", () => {
    const t = "¿Sigues ahí? 🙂 Con gusto te sigo ayudando.";
    expect(fillFollowupVariables(t, { topic: "algo", firstName: "Ana" })).toBe(t);
  });

  it("el tema sale de la Ficha si no se mostró nada", () => {
    expect(followupTopic({ ficha: { destino: "Ciudad B" }, shown: [] })).toBe("Ciudad B");
    expect(followupTopic({ ficha: {}, shown: [] })).toBeNull();
  });
});

describe("seguimiento con contexto armado por código (cero tokens)", () => {
  it("reconoce los textos genéricos y respeta los escritos a propósito", async () => {
    const { isGenericFollowup } = await import("@/server/ai/memory");
    expect(isGenericFollowup("¿Sigues ahí? 🙂 Con gusto te sigo ayudando a encontrar la opción ideal en Ciudad A.")).toBe(true);
    expect(isGenericFollowup("¡Hola! 😊 ¿Seguimos con la búsqueda de tu viaje? Con gusto reviso contigo las opciones.")).toBe(true);
    expect(isGenericFollowup("Esta semana tenemos 20% de descuento en servicio A, ¡aprovecha!")).toBe(false);
  });

  it("primero los horarios que dejó sin elegir", async () => {
    const { buildContextualFollowup } = await import("@/server/ai/memory");
    const t = buildContextualFollowup({
      firstName: "Mario",
      shown: ["Servicio A"],
      pendingSlots: { count: 8, first: "hoy 17:00", service: "Servicio A" },
      pendingQuestion: "¿Qué día te acomoda?",
    })!;
    expect(t).toContain("Mario");
    expect(t).toContain("horarios disponibles");
    expect(t).toContain("Servicio A");
    expect(t).toContain("hoy 17:00");
  });

  it("luego lo que se le mostró, la pregunta pendiente y el tema", async () => {
    const { buildContextualFollowup } = await import("@/server/ai/memory");
    expect(buildContextualFollowup({ shown: ["Producto Beta 200"] })).toContain("Producto Beta 200");
    expect(buildContextualFollowup({ pendingQuestion: "¿Tienes un presupuesto en mente?" })).toContain(
      "¿Tienes un presupuesto en mente?"
    );
    expect(buildContextualFollowup({ topic: "Ciudad B" })).toContain("Ciudad B");
  });

  it("sin nada concreto devuelve null (sale el texto del negocio)", async () => {
    const { buildContextualFollowup } = await import("@/server/ai/memory");
    expect(buildContextualFollowup({ firstName: "Ana" })).toBeNull();
  });

  it("sin nombre el saludo no deja huecos", async () => {
    const { buildContextualFollowup } = await import("@/server/ai/memory");
    expect(buildContextualFollowup({ shown: ["Producto Alfa 100"] })).toMatch(/^Hola 😊 ¿Qué te pareció Producto Alfa 100\?/);
  });
});
