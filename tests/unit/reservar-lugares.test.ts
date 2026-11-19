import { describe, expect, it } from "vitest";
import { buildCandidateSlots, filterFreeSlots, occupies } from "@/server/agenda/availability";
import { normalizeRentalMinutes } from "@/server/agenda/resources";
import { formatDuration, formatMoney, rentalTotalCents } from "@/lib/rental";
import { planBlockSync } from "@/server/agenda/gcal/import";
import { renderLocations } from "@/server/ai/prompts";
import { DEFAULT_CALENDAR_SETTINGS } from "@/server/agenda/settings";

const TZ = "America/Tijuana";

describe("qué ocupa a quién (occupies)", () => {
  const session = (professionalId: string | null, locationId: string | null) => ({ kind: "session" as const, professionalId, locationId });
  const block = (professionalId: string | null, locationId: string | null) => ({ kind: "block" as const, professionalId, locationId });

  it("la reserva de un salón ocupa a ese salón, no a las personas ni a otros salones", () => {
    const r = session(null, "salon1");
    expect(occupies(r, { locationId: "salon1" })).toBe(true);
    expect(occupies(r, { locationId: "salon2" })).toBe(false);
    expect(occupies(r, { professionalId: "ana" })).toBe(false);
    expect(occupies(r, { professionalId: undefined })).toBe(false);
  });

  it("las citas de personas no ocupan el lugar (en una sucursal atienden varios)", () => {
    expect(occupies(session("ana", null), { locationId: "sucursal" })).toBe(false);
  });

  it("un cierre general del negocio cierra los lugares; un cierre de otro lugar, no", () => {
    expect(occupies(block(null, null), { locationId: "salon1" })).toBe(true);
    expect(occupies(block(null, "salon2"), { locationId: "salon1" })).toBe(false);
    expect(occupies(block(null, "salon1"), { locationId: "salon1" })).toBe(true);
    // Un bloqueo de una persona no cierra el lugar.
    expect(occupies(block("ana", null), { locationId: "salon1" })).toBe(false);
  });

  it("para las personas, todo sigue como siempre", () => {
    expect(occupies(session("ana", null), { professionalId: "ana" })).toBe(true);
    expect(occupies(session("luis", null), { professionalId: "ana" })).toBe(false);
    expect(occupies(block(null, null), { professionalId: "ana" })).toBe(true);
    expect(occupies(session(null, null), { professionalId: undefined })).toBe(true);
  });
});

describe("rejilla y huecos de un lugar", () => {
  const settings = { ...DEFAULT_CALENDAR_SETTINGS, timezone: TZ, slotMinutes: 60, bufferMinutes: 0 };
  const hours = { fri: [{ start: "09:00", end: "12:00" }] };

  it("una reserva de 90 min cabe en el horario y empieza a la hora en punto", () => {
    const slots = buildCandidateSlots(settings, "2026-10-09", "2026-10-09", { weeklyHours: hours, durationMinutes: 90 });
    // 09:00-10:30, 10:00-11:30 (11:00-12:30 ya no cabe).
    expect(slots).toHaveLength(2);
    expect(slots[0]!.startUtc).toBe("2026-10-09T16:00:00.000Z"); // 09:00 Tijuana (UTC-7)
    expect(slots[0]!.endUtc).toBe("2026-10-09T17:30:00.000Z");
  });

  it("una reserva existente quita los huecos que se le empalman", () => {
    const slots = buildCandidateSlots(settings, "2026-10-09", "2026-10-09", { weeklyHours: hours, durationMinutes: 60 });
    const busy = [{ startUtc: "2026-10-09T17:00:00.000Z", endUtc: "2026-10-09T18:00:00.000Z" }]; // 10:00-11:00
    const free = filterFreeSlots(slots, busy, { now: new Date("2026-10-01T00:00:00Z"), minNoticeHours: 0, timezone: TZ });
    expect(free.map((s) => s.startUtc)).toEqual(["2026-10-09T16:00:00.000Z", "2026-10-09T18:00:00.000Z"]);
  });
});

describe("tarifas y duraciones", () => {
  it("total = tarifa por hora × duración", () => {
    expect(rentalTotalCents(60000, 60)).toBe(60000);
    expect(rentalTotalCents(60000, 90)).toBe(90000);
    expect(rentalTotalCents(55000, 30)).toBe(27500);
    expect(rentalTotalCents(10000, 45)).toBe(7500);
  });

  it("formatos", () => {
    expect(formatMoney(60000, "MXN")).toBe("$600 MXN");
    expect(formatMoney(150050, "MXN")).toBe("$1,500.5 MXN");
    expect(formatDuration(60)).toBe("1 h");
    expect(formatDuration(90)).toBe("1 h 30 min");
    expect(formatDuration(30)).toBe("30 min");
  });

  it("normalizeRentalMinutes: válidas, sin repetir, ordenadas; sin datos = 60", () => {
    expect(normalizeRentalMinutes([120, 60, 90, 60])).toEqual([60, 90, 120]);
    expect(normalizeRentalMinutes([5, 1000, "x"])).toEqual([60]);
    expect(normalizeRentalMinutes(null)).toEqual([60]);
  });
});

describe("importación de Google a un lugar reservable", () => {
  it("el bloque del lugar no se confunde con el de una persona", () => {
    const existing = [{ id: "b1", professionalId: null, locationId: "salon1", externalRef: "L:ev1", startUtc: "2026-10-09T16:00:00.000Z", durationMinutes: 60 }];
    const wanted = [
      { professionalId: null, locationId: "salon1", externalRef: "L:ev1", startUtc: "2026-10-09T16:00:00.000Z", durationMinutes: 60 },
      { professionalId: null, locationId: "salon2", externalRef: "L:ev1", startUtc: "2026-10-09T16:00:00.000Z", durationMinutes: 60 },
    ];
    const plan = planBlockSync(existing, wanted);
    expect(plan.insert).toHaveLength(1);
    expect(plan.insert[0]?.locationId).toBe("salon2");
    expect(plan.remove).toEqual([]);
  });
});

describe("lo que lee el agente de un lugar que se reserva", () => {
  it("dice duraciones y tarifa por hora", () => {
    const text = renderLocations([
      {
        name: "Salón 1",
        address: null,
        description: null,
        features: [],
        capacity: null,
        pricing: null,
        googleMaps: null,
        appleMaps: null,
        media: 0,
        bookable: true,
        rentalMinutes: [60, 90, 120],
        hourlyPriceCents: 60000,
        currency: "MXN",
      },
    ]);
    expect(text).toContain("SE RESERVA directamente por: 1 h, 90 min, 2 h");
    expect(text).toContain("tarifa $600 MXN por hora");
  });
});
