import { describe, expect, it } from "vitest";
import { restrictToShownDays, resolveExplicitChoice } from "@/server/agenda/choose-slot";
import { singleItemMentioned } from "@/lib/quick-intents";
import { dropRepeatedSentences, tidyReply } from "@/lib/reply-tidy";
import { bookingAnswerText } from "@/server/agenda/booking-talk";

const TZ = "America/Tijuana";
const slot = (day: number, hh: number) => ({
  startUtc: new Date(Date.UTC(2026, 9, day, hh + 7)).toISOString(),
  label: `${day} oct ${hh}:00`,
  professionalId: null,
});

describe("«10 está bien» solo entre los días que se le enseñaron (sandbox de Negocio Ejemplo)", () => {
  // Hay 10:00 reservable cada día de las próximas semanas; la lista enseñó 2 días (hoy y mañana).
  const offers = [
    slot(12, 15),
    slot(12, 16),
    slot(13, 10),
    slot(13, 11),
    ...[14, 15, 16, 17, 19, 20].map((d) => slot(d, 10)),
  ];

  it("con 2 días enseñados, el 10:00 es el de mañana (no 10 opciones)", () => {
    const shown = restrictToShownDays(offers, 2, TZ);
    const r = resolveExplicitChoice({ text: "10 está bien", offers: shown, timezone: TZ, todayISO: "2026-10-12", people: [] });
    expect(r.kind).toBe("chosen");
    if (r.kind === "chosen") expect(r.offer.label).toBe("13 oct 10:00");
  });

  it("sin restringir, el mismo mensaje era ambiguo entre muchos días (el bug)", () => {
    const r = resolveExplicitChoice({ text: "10 está bien", offers, timezone: TZ, todayISO: "2026-10-12", people: [] });
    expect(r.kind).toBe("ambiguous");
  });

  it("sin días enseñados no restringe", () => {
    expect(restrictToShownDays(offers, 0, TZ)).toHaveLength(offers.length);
  });
});

describe("precio: «el premium» es «Plan premium»", () => {
  const items = [
    { id: "a", name: "Plan básico mensual", available: true },
    { id: "b", name: "Plan premium", available: true },
    { id: "c", name: "Plan básico anual", available: true },
    { id: "d", name: "Producto Alfa 100", available: true },
  ];

  it("una palabra que solo está en un artículo", () => {
    expect(singleItemMentioned("¿cuánto cuesta el premium?", items)?.id).toBe("b");
    expect(singleItemMentioned("precio del alfa", items)?.id).toBe("d");
  });

  it("una palabra que está en varios no adivina", () => {
    expect(singleItemMentioned("¿cuánto cuesta el básico?", items)).toBeNull();
    expect(singleItemMentioned("¿cuánto cuesta?", items)).toBeNull();
  });
});

describe("no repetir lo que ya se dijo", () => {
  const previous = ["El servicio A cuesta $650.00 por sesión y se paga en la sucursal. 😊 ¿Necesitas algo más?"];

  it("quita la frase repetida y conserva lo nuevo", () => {
    const out = dropRepeatedSentences(
      "El servicio A cuesta $650.00 por sesión y se paga en la sucursal. Sí, aceptamos tarjeta el día de tu cita.",
      previous
    );
    expect(out).toBe("Sí, aceptamos tarjeta el día de tu cita.");
  });

  it("si todo era repetido, lo deja como estaba", () => {
    const same = "El servicio A cuesta $650.00 por sesión y se paga en la sucursal.";
    expect(dropRepeatedSentences(same, previous)).toBe(same);
  });

  it("tidyReply lo aplica al texto principal", () => {
    const r = tidyReply(
      "El servicio A cuesta $650.00 por sesión y se paga en la sucursal.\n\nSí, aceptamos pago con tarjeta el día de tu cita.",
      [],
      previous
    );
    expect(r.text).toBe("Sí, aceptamos pago con tarjeta el día de tu cita.");
  });
});

describe("respuesta sobre la cita, bien redactada", () => {
  it("dice «tu cita de X está agendada para el …»", () => {
    const t = bookingAnswerText("about", { serviceName: "Servicio A", label: "mar 13 oct, 10:00", professionalName: "ELENA MARTINEZ" });
    expect(t).toContain("tu cita de Servicio A está agendada para el mar 13 oct, 10:00 con ELENA MARTINEZ");
    expect(t).not.toContain("de Servicio A, mar");
  });
});
