import { describe, expect, it } from "vitest";
import { buildBookingIcs, escapeIcsText, foldIcsLine, icsSequence, icsUtc } from "@/lib/ics";

const base = {
  bookingId: "bk_abc123",
  uidDomain: "crm.ejemplo.com",
  startUtc: new Date("2026-10-21T15:30:00.000Z"),
  durationMinutes: 45,
  summary: "Contabilidad Mensual Digital — Realidades Financieras",
  description: "Te atiende: Irwing\nEnlace de la reunión: https://meet.google.com/abc-defg-hij",
  location: "https://meet.google.com/abc-defg-hij",
  url: "https://meet.google.com/abc-defg-hij",
  cancelled: false,
  updatedAt: new Date("2026-10-20T18:00:00.000Z"),
  now: new Date("2026-10-20T18:05:00.000Z"),
};

describe("archivo de calendario de una cita (.ics)", () => {
  it("lleva el evento con UID fijo, hora UTC, duración y estado", () => {
    const ics = buildBookingIcs(base);
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("METHOD:PUBLISH");
    expect(ics).toContain("UID:bk_abc123@crm.ejemplo.com");
    expect(ics).toContain("DTSTART:20261021T153000Z");
    expect(ics).toContain("DTEND:20261021T161500Z"); // 45 min
    expect(ics).toContain("STATUS:CONFIRMED");
    expect(ics).toContain("URL:https://meet.google.com/abc-defg-hij");
  });

  it("trae alarmas en el calendario del cliente (el recordatorio sin plantillas de WhatsApp)", () => {
    const ics = buildBookingIcs(base);
    expect(ics).toContain("TRIGGER:-PT1440M");
    expect(ics).toContain("TRIGGER:-PT30M");
    expect((ics.match(/BEGIN:VALARM/g) ?? []).length).toBe(2);
  });

  it("una cita cancelada sale como CANCEL/CANCELLED, con el MISMO UID y sin alarmas", () => {
    const ics = buildBookingIcs({ ...base, cancelled: true });
    expect(ics).toContain("METHOD:CANCEL");
    expect(ics).toContain("STATUS:CANCELLED");
    expect(ics).toContain("UID:bk_abc123@crm.ejemplo.com");
    expect(ics).not.toContain("VALARM");
  });

  it("SEQUENCE sube con cada modificación para que el calendario ACTUALICE el evento y no lo duplique", () => {
    const antes = icsSequence(new Date("2026-10-20T18:00:00.000Z"));
    const despues = icsSequence(new Date("2026-10-20T18:07:00.000Z"));
    expect(despues).toBeGreaterThan(antes);
    expect(buildBookingIcs({ ...base, updatedAt: new Date("2026-10-20T18:07:00.000Z") })).toContain(`SEQUENCE:${despues}`);
  });

  it("escapa comas, punto y coma, diagonales y saltos de línea del texto", () => {
    // Entrada: a, b; c\d<salto>e  →  Salida: a\, b\; c\\d\ne (con la barra y el salto escapados)
    expect(escapeIcsText(["a, b; c", "d", "e"].join("\\") + "")).toBe("a\\, b\\; c\\\\d\\\\e");
    expect(escapeIcsText("a\nb")).toBe("a\\nb");
  });

  it("dobla las líneas largas a 75 octetos sin partir caracteres de varios bytes", () => {
    const largo = "DESCRIPTION:" + "ñ".repeat(80);
    const folded = foldIcsLine(largo);
    for (const l of folded.split("\r\n")) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    // al desdoblar, vuelve el texto original
    expect(folded.replace(/\r\n /g, "")).toBe(largo);
  });

  it("formatea fechas UTC como iCalendar", () => {
    expect(icsUtc(new Date("2026-01-02T03:04:05.000Z"))).toBe("20260102T030405Z");
  });
});
