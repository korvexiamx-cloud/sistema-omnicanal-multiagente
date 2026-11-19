import { describe, expect, it } from "vitest";
import { isCourtesyOnly } from "@/server/email/parse";
import { parseRequestedTime } from "@/server/agenda/requested-time";
import { isWaitingCourtesy, resolveExplicitChoice } from "@/server/agenda/choose-slot";
import { bookingAnswerText, bookingStillStandsText, bookingTalkKind } from "@/server/agenda/booking-talk";

const TZ = "America/Tijuana";
/** 12 de octubre de 2026 en Mexicali (UTC-7): hora local → instante UTC. */
function slot(day: number, hh: number, mm = 0) {
  const utc = new Date(Date.UTC(2026, 9, day, hh + 7, mm));
  const label = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  return { startUtc: utc.toISOString(), label: `${day} oct ${label}`, professionalId: null };
}
const today = "2026-10-12";
const hours = (day: number, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => slot(day, from + i));
const choose = (text: string, offers: ReturnType<typeof slot>[]) =>
  resolveExplicitChoice({ text, offers, timezone: TZ, todayISO: today, people: [] });

describe("«10:00» ya no es una cortesía (Negocio Ejemplo: «Con gusto, dime cuál horario» a quien SÍ eligió)", () => {
  it("una hora o un número no es cortesía", () => {
    expect(isCourtesyOnly("10:00")).toBe(false);
    expect(isCourtesyOnly("5")).toBe(false);
    expect(isCourtesyOnly("17:30")).toBe(false);
    expect(isCourtesyOnly("6pm")).toBe(false);
  });

  it("las cortesías de verdad siguen siéndolo", () => {
    expect(isCourtesyOnly("gracias")).toBe(true);
    expect(isCourtesyOnly("ok perfecto")).toBe(true);
    expect(isCourtesyOnly("👍")).toBe(true);
  });

  it("con varios horarios ofrecidos, «10:00» no se toma como «gracias»", () => {
    expect(isWaitingCourtesy("10:00", 5)).toBe(false);
    expect(isWaitingCourtesy("gracias", 5)).toBe(true);
  });
});

describe("la hora con relleno de conformidad (Negocio Ejemplo: «A las 10 está bien» sí, «10 está bien» no)", () => {
  it.each([
    ["10 está bien", 10, 0, null],
    ["10 esta bien", 10, 0, null],
    ["las 6 me parece bien", 6, 0, null],
    ["5 por favor", 5, 0, null],
    ["3:30 pm perfecto", 3, 30, "pm"],
    ["a las 4 porfa", 4, 0, null],
    ["6pm", 6, 0, "pm"],
    ["Está bien a las 6pm", 6, 0, "pm"],
  ])("%s", (text, hour, minute, period) => {
    expect(parseRequestedTime(text)).toEqual({ hour, minute, period });
  });

  it("no confunde un número cualquiera con una hora", () => {
    expect(parseRequestedTime("tengo 2 hijos")).toBeNull();
    expect(parseRequestedTime("somos 3 personas, está bien")).toBeNull();
  });
});

describe("el CÓDIGO elige la hora que el cliente contestó", () => {
  // Sonrisa Feliz: la lista traía 18:00 y «6pm» volvió a listar.
  const offers = hours(12, 10, 18);

  it("«6pm» con 18:00 en la lista agenda las 18:00", () => {
    const r = choose("6pm", offers);
    expect(r.kind).toBe("chosen");
    if (r.kind === "chosen") expect(r.offer.label).toContain("18:00");
  });

  it("«10 está bien» agenda las 10:00", () => {
    const r = choose("10 está bien", hours(12, 10, 17));
    expect(r.kind).toBe("chosen");
    if (r.kind === "chosen") expect(r.offer.label).toContain("10:00");
  });

  it("«10:00» agenda las 10:00", () => {
    const r = choose("10:00", hours(12, 10, 17));
    expect(r.kind).toBe("chosen");
  });

  it("«el primero» / «el más temprano» eligen el primero", () => {
    expect(choose("el primero", offers).kind).toBe("chosen");
    expect(choose("el más temprano", offers).kind).toBe("chosen");
  });

  it("un «gracias» o un «ok» NO agenda nada, ni con una sola oferta vigente", () => {
    expect(choose("gracias", offers).kind).toBe("none");
    expect(choose("ok", [slot(12, 17)]).kind).toBe("none");
  });

  it("una hora que no se ofreció no agenda otra (Negocio Ejemplo: «a las 6pm» con solo las 5 libre)", () => {
    expect(choose("a las 6pm", [slot(12, 17)]).kind).toBe("none");
    expect(choose("4:30pm", hours(12, 10, 16)).kind).toBe("none");
  });

  it("una pregunta no es una elección", () => {
    expect(choose("¿tienen a las 5?", offers).kind).toBe("none");
    expect(choose("a las 5, ¿incluye radiografía?", offers).kind).toBe("none");
  });

  it("la misma hora en dos días pregunta cuál", () => {
    const r = choose("a las 10", [...hours(12, 10, 12), ...hours(13, 10, 12)]);
    expect(r.kind).toBe("ambiguous");
  });
});

describe("hablar de la cita que ya tiene (Negocio Ejemplo: «¿No está reservado la 5pm?» → otra lista)", () => {
  it.each([
    "¿No está reservado la 5pm?",
    "Me habías dicho que se había a las 17:00",
    "¿a qué hora es mi cita?",
    "¿ya quedó agendada?",
    "confírmame mi cita",
    "¿sigue en pie mi cita de hoy?",
  ])("%s → pregunta por su cita", (text) => {
    expect(bookingTalkKind(text)).toBe("about");
  });

  it.each(["llego tarde", "Voy a llegar tarde", "me voy a tardar 10 minutos", "voy tarde", "no llego a tiempo"])(
    "%s → avisa que se retrasa",
    (text) => {
      expect(bookingTalkKind(text)).toBe("late");
    }
  );

  it("si además pide cambiar, cancelar o precio, decide el turno normal", () => {
    expect(bookingTalkKind("quiero cambiar mi cita")).toBeNull();
    expect(bookingTalkKind("cancela mi cita")).toBeNull();
    expect(bookingTalkKind("¿cuánto cuesta mi cita?")).toBeNull();
  });

  it("no toma por pregunta de cita algo que no lo es", () => {
    expect(bookingTalkKind("Hola buenas tardes")).toBeNull();
    expect(bookingTalkKind("¿cuántas sucursales hay?")).toBeNull();
  });

  const b = { serviceName: "Servicio A", label: "lun 12 oct, 17:00", professionalName: "Marta Rodriguez" };

  it("contesta con los datos reales de la cita", () => {
    const t = bookingAnswerText("about", b);
    expect(t).toContain("Servicio A");
    expect(t).toContain("17:00");
    expect(t).toContain("Marta Rodriguez");
    expect(bookingAnswerText("late", b)).toMatch(/avis/i);
    expect(bookingStillStandsText(b)).toContain("17:00");
  });
});
