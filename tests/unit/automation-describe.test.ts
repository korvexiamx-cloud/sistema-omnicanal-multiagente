import { describe, expect, it } from "vitest";
import {
  describeCondition,
  describeStep,
  describeTrigger,
  flowSentence,
  formatMinutes,
  type Names,
} from "@/lib/automation-describe";
import type { FlowStep } from "@/lib/automation-flows";

const names: Names = {
  tags: { t1: "VIP" },
  stages: { s1: "CLIENTE" },
  catalog: { c1: "Servicio A" },
  locations: { l1: "Sucursal Centro" },
  profiles: { u1: "Dra. Ana" },
  members: { u1: "Ana" },
};

describe("frases del editor visual", () => {
  it("duraciones en la unidad más natural", () => {
    expect(formatMinutes(45)).toBe("45 minutos");
    expect(formatMinutes(60)).toBe("1 hora");
    expect(formatMinutes(180)).toBe("3 horas");
    expect(formatMinutes(2880)).toBe("2 días");
  });

  it("condiciones con su «no»", () => {
    expect(describeCondition({ type: "text_contains", words: ["precio", "costo"] }, names)).toBe(
      "el mensaje dice «precio» o «costo»"
    );
    expect(describeCondition({ type: "has_tag", tagId: "t1", not: true }, names)).toBe("NO tiene la etiqueta «VIP»");
    expect(describeCondition({ type: "schedule", days: [1, 2, 3, 4, 5], from: "09:00", to: "18:00", not: true }, names)).toBe(
      "es FUERA de lunes a viernes, de 09:00 a 18:00"
    );
    expect(describeCondition({ type: "customer_replied", not: true }, names)).toBe("el cliente no ha contestado");
  });

  it("cada paso dice qué hace con nombres reales y qué le falta", () => {
    expect(describeStep({ type: "send_text", text: "" }, names)).toBe("Falta escribir el mensaje");
    expect(describeStep({ type: "move_stage", stageId: "s1" }, names)).toBe("Pasa a «CLIENTE»");
    expect(describeStep({ type: "move_stage", stageId: "zz" }, names)).toBe("Pasa a «etapa borrada»");
    expect(describeStep({ type: "wait", minutes: 1440 }, names)).toBe("Espera 1 día y sigue");
    expect(describeStep({ type: "create_task", title: "Llamar", priority: "alta", dueInHours: 24 }, names)).toBe(
      "«Llamar» · prioridad alta · en 1 día"
    );
    expect(describeStep({ type: "assign", userId: "" }, names)).toBe("Lo deja sin asignar");
  });

  it("el resumen de un flujo en una oración", () => {
    const steps: FlowStep[] = [
      { type: "add_tag", tagId: "t1" },
      { type: "wait", minutes: 60 },
      { type: "branch", conditions: [{ type: "ai_enabled" }], then: [], else: [] },
    ];
    expect(describeTrigger({ type: "no_reply", hours: 24 }, names)).toBe("El cliente no contesta en 1 día");
    expect(flowSentence({ type: "message_received" }, [{ type: "first_message" }], steps, names)).toBe(
      "Cuando llega un mensaje de un cliente, y es su primer mensaje, entonces: pone una etiqueta → espera → decide según una condición."
    );
    expect(flowSentence({ type: "handoff" }, [], [], names)).toBe(
      "Cuando la IA pasa el chat a una persona: todavía no hace nada."
    );
  });
});
