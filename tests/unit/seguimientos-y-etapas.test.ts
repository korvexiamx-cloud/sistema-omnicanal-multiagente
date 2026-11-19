import { describe, expect, it } from "vitest";
import { isPureGreeting } from "@/server/ai/greeting";
import { autoAdvanceStage, interestedStageId } from "@/server/ai/actions";

const stages = [
  { id: "s_nuevo", kind: "open" as const },
  { id: "s_conv", kind: "open" as const },
  { id: "s_int", kind: "open" as const },
  { id: "s_won", kind: "won" as const },
  { id: "s_lost", kind: "lost" as const },
];

describe("«/start» de Telegram es un saludo (no una petición para el modelo)", () => {
  it("lo reconoce, con o sin código de enlace", () => {
    expect(isPureGreeting("/start")).toBe(true);
    expect(isPureGreeting("/start promo_otono")).toBe(true);
    expect(isPureGreeting("/start@MiBot")).toBe(true);
  });

  it("no toma otros comandos ni textos por saludo", () => {
    expect(isPureGreeting("/help")).toBe(false);
    expect(isPureGreeting("/starting")).toBe(false);
    expect(isPureGreeting("quiero una cita")).toBe(false);
  });

  it("los saludos de siempre siguen igual", () => {
    expect(isPureGreeting("Hola")).toBe(true);
    expect(isPureGreeting("buenas tardes")).toBe(true);
  });
});

describe("«Interesado» por señal (precio u horarios pedidos)", () => {
  it("de «Nuevo» y de «En conversación» pasa a «Interesado»", () => {
    expect(interestedStageId(stages, "s_nuevo")).toBe("s_int");
    expect(interestedStageId(stages, "s_conv")).toBe("s_int");
  });

  it("nunca retrocede ni mueve a quien ya es interesado, cliente o perdido", () => {
    expect(interestedStageId(stages, "s_int")).toBeNull();
    expect(interestedStageId(stages, "s_won")).toBeNull();
    expect(interestedStageId(stages, "s_lost")).toBeNull();
  });

  it("sin tres etapas abiertas o sin etapa actual no hace nada", () => {
    expect(interestedStageId(stages.slice(0, 2), "s_nuevo")).toBeNull();
    expect(interestedStageId(stages, null)).toBeNull();
  });

  it("el avance por actividad de siempre no cambia", () => {
    expect(autoAdvanceStage(stages, "s_nuevo")).toBe("s_conv");
    expect(autoAdvanceStage(stages, "s_conv")).toBeNull();
  });
});
