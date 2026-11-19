import { describe, expect, it } from "vitest";
import {
  allConditionsHold,
  conditionHolds,
  FLOW_TEMPLATES,
  flowInputSchema,
  flowIssues,
  frequencyAllows,
  MACRO_TEMPLATES,
  macroStepsError,
  parseSteps,
  renderVars,
  shapeOf,
  stepSchema,
  TRIGGER_EVENT,
  withinSchedule,
  type Facts,
  type FlowCondition,
} from "@/lib/automation-flows";

const facts = (over: Partial<Facts> = {}): Facts => ({
  text: "Hola, ¿cuánto cuesta la cotización?",
  channel: "whatsapp",
  inboundCount: 1,
  stageId: "stg_1",
  tagIds: ["tag_a"],
  aiEnabled: true,
  assigned: false,
  repliedSinceStart: false,
  now: new Date("2026-10-12T15:00:00Z"), // lunes 09:00 en Ciudad de México
  timezone: "America/Mexico_City",
  ...over,
});

describe("variables de los mensajes", () => {
  it("sustituye nombre, primer nombre, negocio, asignado y etapa", () => {
    const out = renderVars("Hola {primer_nombre}, soy {asignado} de {negocio}. Etapa: {etapa}", {
      primer_nombre: "Ana",
      asignado: "Luis",
      negocio: "Negocio Sur",
      etapa: "INTERESADO",
    });
    expect(out).toBe("Hola Ana, soy Luis de Negocio Sur. Etapa: INTERESADO");
  });

  it("un valor que falta deja un hueco limpio, nunca llaves ni un espacio antes del signo", () => {
    expect(renderVars("¡Hola {primer_nombre}! Gracias", { primer_nombre: "" })).toBe("¡Hola! Gracias");
    expect(renderVars("Hola {nombre}, bienvenido", {})).toBe("Hola, bienvenido");
  });
});

describe("condiciones", () => {
  it("palabras clave sin importar acentos ni mayúsculas", () => {
    const c: FlowCondition = { type: "text_contains", words: ["COTIZACION", "precio"] };
    expect(conditionHolds(c, facts())).toBe(true);
    expect(conditionHolds(c, facts({ text: "Buenas tardes" }))).toBe(false);
  });

  it("«no» invierte el resultado", () => {
    expect(conditionHolds({ type: "has_tag", tagId: "tag_a", not: true }, facts())).toBe(false);
    expect(conditionHolds({ type: "has_tag", tagId: "tag_b", not: true }, facts())).toBe(true);
  });

  it("canal, primer mensaje, etapa, IA, asignación y respuesta", () => {
    expect(conditionHolds({ type: "channel_is", channels: ["instagram"] }, facts())).toBe(false);
    expect(conditionHolds({ type: "channel_is", channels: ["whatsapp", "instagram"] }, facts())).toBe(true);
    expect(conditionHolds({ type: "first_message" }, facts({ inboundCount: 3 }))).toBe(false);
    expect(conditionHolds({ type: "stage_is", stageIds: ["stg_1"] }, facts())).toBe(true);
    expect(conditionHolds({ type: "stage_is", stageIds: ["stg_9"] }, facts({ stageId: null }))).toBe(false);
    expect(conditionHolds({ type: "ai_enabled" }, facts({ aiEnabled: false }))).toBe(false);
    expect(conditionHolds({ type: "assigned", not: true }, facts())).toBe(true);
    expect(conditionHolds({ type: "customer_replied", not: true }, facts())).toBe(true);
  });

  it("todas deben cumplirse", () => {
    const list: FlowCondition[] = [
      { type: "text_contains", words: ["cotización"] },
      { type: "channel_is", channels: ["instagram"] },
    ];
    expect(allConditionsHold(list, facts())).toBe(false);
    expect(allConditionsHold([], facts())).toBe(true);
  });
});

describe("horario", () => {
  const lunesAViernes = { days: [1, 2, 3, 4, 5], from: "09:00", to: "18:00" };

  it("usa la zona horaria del negocio, no la del servidor", () => {
    // 15:00 UTC = 09:00 en CDMX (UTC-6 en octubre de 2026): dentro.
    expect(withinSchedule(lunesAViernes, new Date("2026-10-12T15:00:00Z"), "America/Mexico_City")).toBe(true);
    // 05:00 UTC es domingo 23:00 en CDMX: fuera, aunque en UTC ya sea lunes.
    expect(withinSchedule(lunesAViernes, new Date("2026-10-12T05:00:00Z"), "America/Mexico_City")).toBe(false);
  });

  it("fin de semana queda fuera", () => {
    expect(withinSchedule(lunesAViernes, new Date("2026-10-10T17:00:00Z"), "America/Mexico_City")).toBe(false);
  });

  it("una franja que cruza la medianoche sigue viva en la madrugada del día siguiente", () => {
    const noche = { days: [5], from: "22:00", to: "06:00" }; // viernes 22:00 a sábado 06:00
    // Sábado 03:00 en CDMX = 09:00 UTC.
    expect(withinSchedule(noche, new Date("2026-10-10T09:00:00Z"), "America/Mexico_City")).toBe(true);
    // Viernes 23:00 en CDMX = sábado 05:00 UTC.
    expect(withinSchedule(noche, new Date("2026-10-10T05:00:00Z"), "America/Mexico_City")).toBe(true);
    // Sábado 12:00 en CDMX: ya terminó.
    expect(withinSchedule(noche, new Date("2026-10-10T18:00:00Z"), "America/Mexico_City")).toBe(false);
  });

  it("«fuera de horario» es la franja con «no»", () => {
    const fuera: FlowCondition = { type: "schedule", ...lunesAViernes, not: true };
    expect(conditionHolds(fuera, facts())).toBe(false);
    expect(conditionHolds(fuera, facts({ now: new Date("2026-10-13T03:00:00Z") }))).toBe(true); // lunes 21:00
  });
});

describe("frecuencia", () => {
  const now = new Date("2026-10-12T12:00:00Z");
  it("siempre corre; una vez solo si nunca ha corrido", () => {
    expect(frequencyAllows("always", new Date(now.getTime() - 1000), now)).toBe(true);
    expect(frequencyAllows("once", null, now)).toBe(true);
    expect(frequencyAllows("once", new Date("2026-01-01"), now)).toBe(false);
  });
  it("por hora y por día esperan su ventana", () => {
    expect(frequencyAllows("hourly", new Date(now.getTime() - 30 * 60_000), now)).toBe(false);
    expect(frequencyAllows("hourly", new Date(now.getTime() - 61 * 60_000), now)).toBe(true);
    expect(frequencyAllows("daily", new Date(now.getTime() - 23 * 3_600_000), now)).toBe(false);
    expect(frequencyAllows("daily", new Date(now.getTime() - 25 * 3_600_000), now)).toBe(true);
  });
});

describe("borradores y revisión", () => {
  it("un flujo sin pasos o con campos vacíos no se puede encender", () => {
    expect(flowIssues({ conditions: [], steps: [] })).toEqual(["Agrega al menos un paso."]);
    const issues = flowIssues({
      conditions: [{ type: "text_contains", words: ["  "] }],
      steps: [
        { type: "send_text", text: " " },
        { type: "add_tag", tagId: "" },
        { type: "wait", minutes: 10 },
      ],
    });
    expect(issues).toContain("Paso 1: escribe el mensaje.");
    expect(issues).toContain("Paso 2: elige la etiqueta.");
    expect(issues).toContain("Condición: escribe al menos una palabra.");
  });

  it("un flujo completo no tiene pendientes", () => {
    expect(
      flowIssues({
        conditions: [],
        steps: [{ type: "send_text", text: "Hola" }, { type: "wait", minutes: 60 }, { type: "set_ai", enabled: true }],
      })
    ).toEqual([]);
  });

  it("las macros no admiten esperas", () => {
    expect(macroStepsError([{ type: "send_text", text: "x" }])).toBeNull();
    expect(macroStepsError([{ type: "wait", minutes: 5 }])).not.toBeNull();
  });

  it("lo guardado que ya no valida se descarta sin tumbar el resto", () => {
    const steps = parseSteps([
      { type: "send_text", text: "ok" },
      { type: "paso_viejo", foo: 1 },
      { type: "wait", minutes: -4 },
      { type: "set_ai", enabled: false },
    ]);
    expect(steps.map((s) => s.type)).toEqual(["send_text", "set_ai"]);
    expect(parseSteps("nada")).toEqual([]);
  });

  it("tope de espera: 30 días", () => {
    expect(stepSchema.safeParse({ type: "wait", minutes: 60 * 24 * 30 }).success).toBe(true);
    expect(stepSchema.safeParse({ type: "wait", minutes: 60 * 24 * 31 }).success).toBe(false);
  });
});

describe("puntos de partida", () => {
  it("cada plantilla de flujo valida con el esquema de guardado", () => {
    for (const t of FLOW_TEMPLATES) {
      const r = flowInputSchema.safeParse({
        name: t.name,
        trigger: t.trigger,
        conditions: t.conditions,
        steps: t.steps,
        frequency: t.frequency,
      });
      expect(r.success, t.id).toBe(true);
    }
  });

  it("las plantillas con etiqueta o etapa dejan pendiente elegirla (no se enciende solas)", () => {
    const palabra = FLOW_TEMPLATES.find((t) => t.id === "palabra-clave");
    expect(palabra && flowIssues(palabra).length).toBeGreaterThan(0);
    const horario = FLOW_TEMPLATES.find((t) => t.id === "fuera-de-horario");
    expect(horario && flowIssues(horario)).toEqual([]);
  });

  it("las macros de ejemplo no traen esperas", () => {
    for (const m of MACRO_TEMPLATES) expect(macroStepsError(m.steps), m.id).toBeNull();
  });

  it("solo hay un disparador sin evento (el que arranca el barrido)", () => {
    const sinEvento = Object.entries(TRIGGER_EVENT).filter(([, ev]) => ev === null).map(([t]) => t);
    expect(sinEvento).toEqual(["no_reply"]);
    // message.sent jamás dispara un flujo: un flujo que manda mensajes se dispararía solo.
    expect(Object.values(TRIGGER_EVENT)).not.toContain("message.sent");
  });
});

describe("a quién le tocó un evento", () => {
  it("mensaje entrante", () => {
    expect(
      shapeOf("message.received", { conversationId: "cv_1", contact: { id: "ct_1" }, message: { text: "hola" } })
    ).toEqual({ conversationId: "cv_1", contactId: "ct_1", text: "hola" });
  });
  it("cambio de etapa trae el contacto y la etapa destino", () => {
    expect(shapeOf("lead.stage_changed", { contactId: "ct_1", toStageId: "stg_2" })).toEqual({
      contactId: "ct_1",
      toStageId: "stg_2",
    });
  });
  it("traspaso a una persona solo trae la conversación; un evento ajeno, nada", () => {
    expect(shapeOf("conversation.handoff", { conversationId: "cv_9", reason: "cliente" })).toEqual({
      conversationId: "cv_9",
    });
    expect(shapeOf("otra.cosa", { x: 1 })).toEqual({});
  });
});
