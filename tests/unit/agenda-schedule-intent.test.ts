import { describe, expect, it } from "vitest";
import { hasScheduleIntent, mentionedAll, mentionedName, wantsToSchedule } from "@/server/agenda/schedule-intent";

describe("wantsToSchedule", () => {
  it.each([
    "Quiero agendar una cita",
    "hola, quisiera una cita para mañana",
    "Necesito agendar para el viernes",
    "me gustaría reservar",
    "¿Puedo agendar una cita?",
    "Se puede sacar cita para el lunes?",
    "agéndame para mañana por favor",
    "¿Tienen espacio mañana?",
    "Tienen disponibilidad el viernes?",
    "cita para mañana",
  ])("sí: %s", (t) => expect(wantsToSchedule(t)).toBe(true));

  it.each([
    "¿Cuánto cuesta una cita?",
    "Quiero cancelar mi cita",
    "quiero reagendar mi cita",
    "Tengo dolor y quiero una cita urgente",
    "Tengo una queja, quiero una cita con el gerente",
    "¿Qué incluye la limpieza?",
    "gracias",
    "Hola",
    "el viernes a las 10",
    "¿dónde están ubicados?",
    "¿Tienen horario de atención los sábados?",
    "",
  ])("no: %s", (t) => expect(wantsToSchedule(t)).toBe(false));

  it("un mensaje largo no cuenta como petición simple", () => {
    expect(wantsToSchedule("quiero agendar " + "muy ".repeat(60) + "pronto")).toBe(false);
  });
});

describe("mentionedName", () => {
  const services = ["Servicio A", "Servicio B", "Consulta general"];
  it("encuentra el servicio nombrado", () => {
    expect(mentionedName(services, "quiero una cita para servicio A")).toBe("Servicio A");
    expect(mentionedName(services, "cita de servicio B mañana")).toBe("Servicio B");
  });
  it("null si no nombra ninguno", () => {
    expect(mentionedName(services, "quiero una cita")).toBeNull();
  });
  it("por primer nombre si es único, null si es ambiguo", () => {
    expect(mentionedName(["Laura Pérez", "Diego Ruiz"], "con Laura por favor")).toBe("Laura Pérez");
    expect(mentionedName(["Laura Pérez", "Laura Ruiz"], "con Laura por favor")).toBeNull();
    expect(mentionedName(["Laura Pérez", "Laura Ruiz"], "con Laura Ruiz")).toBe("Laura Ruiz");
  });
});

describe("preguntas del motor de agenda", () => {
  it("reconoce de qué pregunta es la respuesta del cliente", async () => {
    const { pendingAgendaQuestion, ASK_SERVICE, ASK_LOCATION, ASK_PROFESSIONAL } = await import("@/server/agenda/schedule-intent");
    expect(pendingAgendaQuestion(`${ASK_SERVICE}\n➡️ Limpieza (45 min)`)).toBe("service");
    expect(pendingAgendaQuestion(`${ASK_LOCATION}\n➡️ Salón 1`)).toBe("location");
    expect(pendingAgendaQuestion(`${ASK_PROFESSIONAL}\n➡️ Laura`)).toBe("professional");
    expect(pendingAgendaQuestion("Hola, ¿en qué te ayudo?")).toBeNull();
    expect(pendingAgendaQuestion(null)).toBeNull();
  });
  it("toma lo que el cliente ya dijo en mensajes anteriores", async () => {
    const { mentionedInTexts } = await import("@/server/agenda/schedule-intent");
    const pros = ["Laura Pérez", "Diego Ruiz"];
    expect(mentionedInTexts(pros, ["limpieza", "quiero cita con Laura para mañana"])).toBe("Laura Pérez");
    expect(mentionedInTexts(pros, ["limpieza"])).toBeNull();
  });
});

describe("hasScheduleIntent (precio + agendar)", () => {
  it("solo preguntar el precio NO es pedir horarios", () => {
    expect(hasScheduleIntent("¿Cuánto cuesta un servicio A?")).toBe(false);
    expect(hasScheduleIntent("precio del servicio B")).toBe(false);
  });

  it("pedir cita sí lo es, aunque venga mezclado con el precio", () => {
    expect(hasScheduleIntent("¿Cuánto cuesta y quiero agendar una cita?")).toBe(true);
    expect(hasScheduleIntent("¿tienen espacio mañana?")).toBe(true);
    expect(hasScheduleIntent(null)).toBe(false);
  });
});

describe("wantsToSchedule: reembolsos y quejas NO son pedir cita", () => {
  it.each([
    "quiero que me reembolsen mi reservación",
    "Quiero que me reembolsen mi reservación, hablen con el gerente",
    "quiero una devolución de mi reservación",
    "necesito que el gerente revise mi reservación",
  ])("no agenda: %s", (text) => {
    expect(wantsToSchedule(text)).toBe(false);
  });

  it.each(["quiero hacer una reservación", "Quiero reservar una mesa para el sábado", "necesito una cita"])(
    "sigue agendando: %s",
    (text) => {
      expect(wantsToSchedule(text)).toBe(true);
    }
  );
});

describe("mentionedAll: dos servicios en una misma petición", () => {
  const services = ["Valoración dental", "Limpieza dental", "Limpieza profunda", "Ortodoncia (brackets)"];
  it("detecta los dos servicios nombrados", () => {
    expect(mentionedAll(services, "quiero limpieza dental y también valoración dental, una después de la otra")).toEqual([
      "Valoración dental",
      "Limpieza dental",
    ]);
  });
  it("reconoce el nombre sin lo que va entre paréntesis", () => {
    expect(mentionedAll(services, "quiero ortodoncia y valoración dental")).toEqual(["Valoración dental", "Ortodoncia (brackets)"]);
  });
  it("un servicio dentro de otro más largo cuenta como uno solo", () => {
    expect(mentionedAll(services, "quiero una limpieza profunda")).toEqual(["Limpieza profunda"]);
  });
  it("un solo servicio o ninguno", () => {
    expect(mentionedAll(services, "agéndame una valoración dental")).toEqual(["Valoración dental"]);
    expect(mentionedAll(services, "hola")).toEqual([]);
    expect(mentionedAll(services, null)).toEqual([]);
  });
});
