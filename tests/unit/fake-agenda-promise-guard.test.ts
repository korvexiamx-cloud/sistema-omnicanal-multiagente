import { describe, expect, it } from "vitest";
import {
  containsFakeAgendaPromise,
  isSlotsOnlyPromise,
  containsUngroundedAvailabilityDecline,
  findNamedProfessional,
  agendaActionForPromise,
} from "@/server/ai/pipeline";

/**
 * El modelo a veces "confirmaba" agendar o prometía compartir horarios
 * usando una acción reply/update_lead en vez de offer_slots/book_slot: el
 * texto sonaba a que la cita quedó agendada, pero el motor real nunca corrió
 * y no se creaba ninguna cita. Esta guardia detecta el patrón
 * determinísticamente en vez de depender de que el prompt baste.
 */
describe("containsFakeAgendaPromise", () => {
  it("detecta una confirmación de cita sin haber llamado a book_slot", () => {
    expect(containsFakeAgendaPromise("Listo, te agendo el servicio A para mañana a las 09:00.")).toBe(true);
  });

  it("detecta 'agendando tu cita'", () => {
    expect(containsFakeAgendaPromise("Perfecto, agendando tu cita para servicio A.")).toBe(true);
  });

  it("detecta la promesa de compartir horarios sin haber llamado a offer_slots", () => {
    expect(containsFakeAgendaPromise("Ahora te comparto los horarios disponibles para tu cita.")).toBe(true);
  });

  it("no marca una respuesta que no habla de agendar", () => {
    expect(containsFakeAgendaPromise("Claro, el servicio A cuesta $600 y dura 45 minutos.")).toBe(false);
  });

  it("no marca una pregunta de seguimiento sin prometer nada", () => {
    expect(containsFakeAgendaPromise("¿Tienes algún día u hora en mente para tu cita?")).toBe(false);
  });
});

/**
 * Transcripción real: el cliente pidió "el viernes 3 de octubre" y el agente
 * contestó "no hay disponibilidad... para el viernes 3 de octubre" sin haber
 * vuelto a consultar la agenda (offer_slots) — un decline que puede ser
 * falso. Esta guardia detecta el patrón para forzar una consulta real.
 */
describe("containsUngroundedAvailabilityDecline", () => {
  it("detecta 'no hay disponibilidad'", () => {
    expect(
      containsUngroundedAvailabilityDecline(
        "Lo siento, pero no hay disponibilidad para servicio A el viernes 3 de octubre."
      )
    ).toBe(true);
  });

  it("detecta 'no tenemos horario' / 'no tenemos disponibilidad'", () => {
    expect(containsUngroundedAvailabilityDecline("No tenemos disponibilidad a la 1.")).toBe(true);
    expect(containsUngroundedAvailabilityDecline("No tenemos horarios ese día.")).toBe(true);
  });

  it("no marca una respuesta que sí ofrece horarios", () => {
    expect(
      containsUngroundedAvailabilityDecline("Tengo estos horarios disponibles:\n• hoy a las 09:00")
    ).toBe(false);
  });

  it("no marca texto ajeno a la agenda", () => {
    expect(containsUngroundedAvailabilityDecline("No tenemos envíos a esa ciudad.")).toBe(false);
  });
});

/**
 * Transcripción real: el agente dijo "se puede agendar con Laura Pérez" y
 * luego "te agendo... con Laura Pérez", pero la cita real quedó con Luisa
 * Gimenez porque la oferta nunca se fijó a Laura. Esta guardia encuentra el
 * nombre mencionado para poder exigir que se fije de verdad o no se nombre.
 */
describe("findNamedProfessional", () => {
  const nombres = ["Laura Pérez", "Luisa Gimenez"];

  it("encuentra el nombre exacto mencionado en la frase", () => {
    expect(findNamedProfessional("El servicio A se puede agendar con Laura Pérez.", nombres)).toBe(
      "Laura Pérez"
    );
  });

  it("es insensible a acentos y mayúsculas", () => {
    expect(findNamedProfessional("listo, te agendo con LAURA PÉREZ", nombres)).toBe("Laura Pérez");
  });

  it("no encuentra nada si la respuesta es genérica", () => {
    expect(
      findNamedProfessional("Cualquiera de nuestro equipo puede atenderte.", nombres)
    ).toBeNull();
  });

  it("sin profesionales dados de alta, no hay nada que encontrar", () => {
    expect(findNamedProfessional("con Laura Pérez", [])).toBeNull();
  });
});

describe("promesas de buscar horarios", () => {
  it.each([
    "Un momento, por favor, mientras busco los horarios disponibles para mañana.",
    "Déjame revisar la disponibilidad y te aviso.",
    "Te paso los horarios enseguida.",
  ])("detecta: %s", (text) => {
    expect(containsFakeAgendaPromise(text)).toBe(true);
    expect(isSlotsOnlyPromise(text)).toBe(true);
  });

  it("una cita ya agendada no cuenta como solo-horarios", () => {
    expect(isSlotsOnlyPromise("Listo, te agendo mañana a las 9, revisa la agenda.")).toBe(false);
  });
});

describe("agendaActionForPromise: el código decide, sin reintentar con el modelo", () => {
  it("«te muestro horarios» → offer_slots con su misma frase", () => {
    expect(agendaActionForPromise("Ahora te comparto los horarios disponibles.")).toEqual({
      action: "offer_slots",
      reply: "Ahora te comparto los horarios disponibles.",
    });
  });
  it("«te agendo» → book_slot (el código resuelve el horario con lo que escribió el cliente)", () => {
    expect(agendaActionForPromise("Listo, te agendo para mañana a las 9.")?.action).toBe("book_slot");
  });
  it("«no hay disponibilidad» sin consultar → offer_slots con la agenda real, sin la frase falsa", () => {
    expect(agendaActionForPromise("Lo siento, no hay disponibilidad ese día.")).toEqual({ action: "offer_slots" });
  });
  it("un texto normal no se toca", () => {
    expect(agendaActionForPromise("La limpieza cuesta $600 y dura 45 minutos.")).toBeNull();
  });
});

/**
 * Regresión (clínica y taller en Probar agente): el cierre de venta normal «El precio es $450. ¿Te agendo una cita?» se
 * tomaba por la promesa «te agendo», se convertía en book_slot y el cliente recibía el menú «¿Qué servicio te gustaría
 * agendar?» en lugar de la ficha con su foto o video. Una PREGUNTA no es una promesa.
 */
describe("una pregunta no es una promesa de agenda", () => {
  it("«¿Te agendo una cita?» tras dar el precio no cuenta", () => {
    expect(containsFakeAgendaPromise("El cambio de aceite cuesta $450 🔧 ¿Te agendo una cita?")).toBe(false);
    expect(agendaActionForPromise("El cambio de aceite cuesta $450 🔧 ¿Te agendo una cita?")).toBeNull();
  });

  it("«¿Quieres que te muestre los horarios…?» tampoco", () => {
    expect(containsFakeAgendaPromise("¡Con gusto! 😊 ¿Quieres que te comparta los horarios disponibles?")).toBe(false);
  });

  it("una promesa en una frase aparte SIGUE detectándose", () => {
    expect(containsFakeAgendaPromise("Va. Te agendo mañana a las 9. ¿Algo más?")).toBe(true);
    expect(containsFakeAgendaPromise("Listo, te agendo la revisión\n¿Necesitas algo más?")).toBe(true);
  });

  it("sin signos de pregunta nada cambia", () => {
    expect(containsFakeAgendaPromise("Perfecto, agendando tu cita para servicio A.")).toBe(true);
    expect(containsFakeAgendaPromise("Ahora te comparto los horarios disponibles para tu cita.")).toBe(true);
  });
});
