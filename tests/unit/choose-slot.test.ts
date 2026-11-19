import { describe, expect, it } from "vitest";
import { asksToCancelBooking, isWaitingCourtesy, resolveClientChoice, resolveExplicitChoice, wantsConfirmNow, wantsToCancel } from "@/server/agenda/choose-slot";

const tz = "America/Tijuana"; // UTC-7 en octubre
const FER = { id: "p_fer", name: "ELENA MARTINEZ" };
const MEL = { id: "p_mel", name: "MARTA RODRIGUEZ" };
const people = [FER, MEL];
const todayISO = "2026-10-07";

// jueves 8 oct: 10:00, 10:30, 15:00 (Elena); viernes 9 oct: 10:00 (Elena). Marta: jueves 10:00 (alternativa).
const o = (startUtc: string, label: string, professionalId: string) => ({ startUtc, label, professionalId });
const melJue10 = o("2026-10-08T17:00:00.000Z", "jue 8 oct, 10:00", MEL.id);
const ferJue1030 = o("2026-10-08T17:30:00.000Z", "jue 8 oct, 10:30", FER.id);
const ferJue15 = o("2026-10-08T22:00:00.000Z", "jue 8 oct, 15:00", FER.id);
const ferVie10 = o("2026-10-09T17:00:00.000Z", "vie 9 oct, 10:00", FER.id);
const ferJue10 = o("2026-10-08T17:00:00.000Z", "jue 8 oct, 10:00", FER.id);
const base = { timezone: tz, todayISO, people };

describe("resolveClientChoice", () => {
  it("«sí quiero agendar mañana» NO es elegir un horario", () => {
    const offers = [ferJue10, ferJue1030, ferJue15];
    expect(resolveClientChoice({ ...base, offers, texts: ["Si quiero agendar mañana"] }).kind).toBe("none");
    expect(resolveClientChoice({ ...base, offers, texts: ["Para mañana por favor"] }).kind).toBe("none");
    expect(resolveClientChoice({ ...base, offers, texts: ["sí"] }).kind).toBe("none");
  });

  it("una hora que coincide con un solo horario lo elige", () => {
    const offers = [ferJue10, ferJue1030, ferJue15];
    const r = resolveClientChoice({ ...base, offers, texts: ["a las 10:30"] });
    expect(r).toMatchObject({ kind: "chosen", offer: { startUtc: ferJue1030.startUtc } });
    const tarde = resolveClientChoice({ ...base, offers, texts: ["a las 3 de la tarde"] });
    expect(tarde).toMatchObject({ kind: "chosen", offer: { startUtc: ferJue15.startUtc } });
  });

  it("una hora que no está ofrecida no elige nada", () => {
    expect(resolveClientChoice({ ...base, offers: [ferJue10, ferJue15], texts: ["a las 4"] }).kind).toBe("none");
  });

  it("la misma hora en dos días es ambigua, salvo que diga el día", () => {
    const offers = [ferJue10, ferVie10];
    expect(resolveClientChoice({ ...base, offers, texts: ["a las 10"] }).kind).toBe("ambiguous");
    expect(resolveClientChoice({ ...base, offers, texts: ["mañana a las 10"] })).toMatchObject({
      kind: "chosen",
      offer: { startUtc: ferJue10.startUtc },
    });
  });

  it("tras un conflicto, «con Marta» elige su horario aunque no diga la hora", () => {
    const offers = [melJue10, ferJue15, ferVie10];
    expect(resolveClientChoice({ ...base, offers, texts: ["Si con Marta"] })).toMatchObject({
      kind: "chosen",
      offer: { professionalId: MEL.id },
    });
  });

  it("«con Elena» con varios horarios suyos pregunta cuál", () => {
    const offers = [melJue10, ferJue15, ferVie10];
    const r = resolveClientChoice({ ...base, offers, texts: ["con Elena"] });
    expect(r.kind).toBe("ambiguous");
  });

  it("posición: el primero / el último", () => {
    const offers = [ferJue10, ferJue1030, ferJue15];
    expect(resolveClientChoice({ ...base, offers, texts: ["el primero"] })).toMatchObject({
      kind: "chosen",
      offer: { startUtc: ferJue10.startUtc },
    });
    expect(resolveClientChoice({ ...base, offers, texts: ["el último por favor"] })).toMatchObject({
      kind: "chosen",
      offer: { startUtc: ferJue15.startUtc },
    });
  });

  it("con una sola oferta vigente basta cualquier respuesta; sin ofertas no hay nada", () => {
    expect(resolveClientChoice({ ...base, offers: [ferJue10], texts: ["sí"] }).kind).toBe("chosen");
    expect(resolveClientChoice({ ...base, offers: [], texts: ["a las 10"] }).kind).toBe("none");
  });

  it("funciona sin personas (agenda de un solo calendario)", () => {
    const offers = [
      { startUtc: ferJue10.startUtc, label: "jue 8 oct, 10:00" },
      { startUtc: ferJue15.startUtc, label: "jue 8 oct, 15:00" },
    ];
    expect(resolveClientChoice({ ...base, people: [], offers, texts: ["a las 3 pm"] })).toMatchObject({
      kind: "chosen",
      offer: { startUtc: ferJue15.startUtc },
    });
  });
});

describe("wantsToCancel", () => {
  it("detecta que el cliente pide cancelar", () => {
    expect(wantsToCancel(["Mejor ya no voy a poder, cancélala por favor"])).toBe(true);
    expect(wantsToCancel(["quiero cancelar mi cita"])).toBe(true);
    expect(wantsToCancel(["ya no puedo ir"])).toBe(true);
  });

  it("no cancela por mensajes que no lo piden", () => {
    expect(wantsToCancel(["Quiero servicio B"])).toBe(false);
    expect(wantsToCancel(["a las 10 am", "sí"])).toBe(false);
  });
});

describe("nombres repetidos (10 personas, dos con el mismo nombre de pila)", () => {
  const J1 = { id: "p_j1", name: "JUAN PEREZ" };
  const J2 = { id: "p_j2", name: "JUAN LOPEZ" };
  const offers = [
    { startUtc: "2026-10-08T17:00:00.000Z", label: "jue 8 oct, 10:00", professionalId: J1.id },
    { startUtc: "2026-10-08T17:30:00.000Z", label: "jue 8 oct, 10:30", professionalId: J2.id },
  ];

  it("con el apellido elige a la persona correcta", () => {
    const r = resolveClientChoice({ ...base, people: [J1, J2], offers, texts: ["con Juan Lopez"] });
    expect(r).toMatchObject({ kind: "chosen", offer: { professionalId: J2.id } });
  });

  it("solo con «Juan» no adivina: no elige a nadie", () => {
    expect(resolveClientChoice({ ...base, people: [J1, J2], offers, texts: ["con Juan"] }).kind).toBe("none");
  });
});

describe("«el más temprano» y cortesías sueltas (regresión del Laboratorio)", () => {
  // Ofertas en desorden a propósito: «el más temprano» es el de menor fecha, no el primero de la lista.
  const offers = [ferJue15, ferVie10, ferJue10, ferJue1030];

  it("«el más temprano que tengan, apártamelo» elige el primer horario", () => {
    const r = resolveClientChoice({ ...base, offers, texts: ["Me late el más temprano que tengan, apártamelo por favor"] });
    expect(r).toMatchObject({ kind: "chosen", offer: { startUtc: ferJue10.startUtc } });
  });

  it("acepta otras formas: «lo más pronto», «cuanto antes», «lo antes posible»", () => {
    for (const t of ["lo más pronto que puedas", "cuanto antes", "lo antes posible por favor", "el primero que haya"]) {
      expect(resolveClientChoice({ ...base, offers, texts: [t] })).toMatchObject({
        kind: "chosen",
        offer: { startUtc: ferJue10.startUtc },
      });
    }
  });

  it("respeta el día que dijo: «mañana lo más pronto» elige el más temprano de ESE día", () => {
    const r = resolveClientChoice({ ...base, offers: [ferJue10, ferVie10], texts: ["el viernes lo más pronto"] });
    expect(r).toMatchObject({ kind: "chosen", offer: { startUtc: ferVie10.startUtc } });
  });

  it("«uno más temprano que ese» pide OTRO horario: no elige entre los ofrecidos", () => {
    expect(resolveClientChoice({ ...base, offers, texts: ["tienes uno más temprano que ese?"] }).kind).toBe("none");
  });

  it("un «gracias» suelto no elige nada", () => {
    expect(resolveClientChoice({ ...base, offers, texts: ["Gracias"] }).kind).toBe("none");
  });
});

describe("isWaitingCourtesy", () => {
  it("cortesía suelta con varios horarios ofrecidos: se espera la elección", () => {
    for (const t of ["Gracias", "ok", "perfecto, gracias", "muchas gracias 😊", "Va, gracias"]) {
      expect(isWaitingCourtesy(t, 5)).toBe(t !== "Va, gracias");
    }
  });

  it("con UN solo horario vigente «ok» es aceptarlo: no se frena", () => {
    expect(isWaitingCourtesy("ok", 1)).toBe(false);
    expect(isWaitingCourtesy("gracias", 0)).toBe(false);
  });

  it("una pregunta o una elección no es cortesía", () => {
    expect(isWaitingCourtesy("gracias, ¿tienen a las 10?", 4)).toBe(false);
    expect(isWaitingCourtesy("a las 10:30", 4)).toBe(false);
    expect(isWaitingCourtesy(null, 4)).toBe(false);
  });
});

describe("«la hora más cercana / más temprana» elige sin volver a preguntar", () => {
  const offers = [ferJue10, ferJue1030, ferJue15];
  const explicit = (text: string, list = offers) => resolveExplicitChoice({ ...base, offers: list, text });

  it("«la hora más temprana que tengas» y «la más cercana» toman el primer horario", () => {
    expect(explicit("A la hora más temprana que tengas, confírmala")).toMatchObject({ kind: "chosen", offer: { startUtc: ferJue10.startUtc } });
    expect(explicit("dame lo más cercano y confírmala")).toMatchObject({ kind: "chosen", offer: { startUtc: ferJue10.startUtc } });
  });

  it("con una hora dicha toma el ofrecido que queda más cerca de ella", () => {
    expect(explicit("la hora más cercana a las 11:00, confírmala")).toMatchObject({ kind: "chosen", offer: { startUtc: ferJue1030.startUtc } });
    expect(explicit("lo más cercano a las 2 de la tarde")).toMatchObject({ kind: "chosen", offer: { startUtc: ferJue15.startUtc } });
  });

  it("«uno más cercano que ese» sigue pidiendo OTRO horario, no elige", () => {
    expect(explicit("¿tienes uno más cercano que ese?").kind).toBe("none");
    expect(explicit("uno más cercano que ese").kind).toBe("none");
  });
});

describe("wantsConfirmNow", () => {
  it.each(["a las 11:00, confírmala", "confírmalas por favor", "agéndala a las 10", "resérvala"])("sí: %s", (t) =>
    expect(wantsConfirmNow(t)).toBe(true)
  );
  it.each(["Quiero agendar una limpieza mañana a las 10", "¿la puedes confirmar?", "gracias", ""])("no: %s", (t) =>
    expect(wantsConfirmNow(t)).toBe(false)
  );
});

describe("un día nombrado sin horarios ofrecidos no es elegir de la lista", () => {
  // Oferta solo del jueves 8 y viernes 9 de octubre; hoy es 2026-10-07.
  const offers = [ferJue10, ferJue1030, ferJue15, ferVie10];

  it("«el sábado a las 10» (no se ofreció sábado) no toma el 10:00 de otro día", () => {
    expect(resolveClientChoice({ ...base, offers, texts: ["Entonces el sábado a las 10:00, confírmala."] }).kind).toBe("none");
    expect(resolveExplicitChoice({ ...base, offers, text: "Entonces el sábado a las 10:00, confírmala." }).kind).toBe("none");
  });

  it("«el 25 de diciembre a las 4» tampoco reparte la hora entre los días ofrecidos", () => {
    const r = resolveClientChoice({ ...base, offers, texts: ["El 25 de diciembre a las 3 de la tarde, confírmala."] });
    expect(r.kind).toBe("none");
  });

  it("si el día nombrado SÍ tiene ofertas, se elige dentro de ese día", () => {
    expect(resolveClientChoice({ ...base, offers, texts: ["el viernes a las 10"] })).toMatchObject({
      kind: "chosen",
      offer: { startUtc: ferVie10.startUtc },
    });
  });
});

describe("asksToCancelBooking: cancelar dicho de forma explícita", () => {
  it.each(["Ya no puedo, cancela mi cita", "quiero anular mi reservación", "cancélame el turno por favor"])("sí: %s", (t) =>
    expect(asksToCancelBooking(t)).toBe(true)
  );
  it.each(["ya no me interesa, dar de baja", "no quiero recibir más mensajes", "¿puedo cancelar mi cita?", "gracias", ""])("no: %s", (t) =>
    expect(asksToCancelBooking(t)).toBe(false)
  );
});
