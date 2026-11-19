import { describe, expect, it } from "vitest";
import {
  clusterSlotsByDay,
  MAX_CONCURRENT_LIMIT,
  normalizeMaxConcurrent,
  normalizePlaceNumbers,
  overlapCount,
  placeFits,
  saturatedIntervals,
} from "@/lib/shared-place";
import { clusterGapFor, sharedPlaceOf } from "@/server/agenda/availability";
import { DEFAULT_CALENDAR_SETTINGS } from "@/server/agenda/settings";
import type { AgendaLocation, Professional } from "@/server/agenda/resources";

/** Atenciones al mismo tiempo por lugar (sillón, cabina…) y citas agrupadas. Sin BD ni reloj. */

const MX = "America/Mexico_City"; // UTC-6, sin horario de verano
/** Hora de pared del 13/oct/2026 en México → ISO UTC. */
const at = (hh: number, mm = 0, day = 13) =>
  `2026-10-${String(day).padStart(2, "0")}T${String(hh + 6).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00.000Z`;
const iv = (from: [number, number], to: [number, number], day = 13) => ({
  startUtc: at(from[0], from[1], day),
  endUtc: at(to[0], to[1], day),
});

describe("normalizeMaxConcurrent", () => {
  it("vacío, cero o basura = sin límite", () => {
    expect(normalizeMaxConcurrent(null)).toBeNull();
    expect(normalizeMaxConcurrent(undefined)).toBeNull();
    expect(normalizeMaxConcurrent("")).toBeNull();
    expect(normalizeMaxConcurrent(0)).toBeNull();
    expect(normalizeMaxConcurrent(-2)).toBeNull();
    expect(normalizeMaxConcurrent("abc")).toBeNull();
  });
  it("redondea y topa", () => {
    expect(normalizeMaxConcurrent(2)).toBe(2);
    expect(normalizeMaxConcurrent("3")).toBe(3);
    expect(normalizeMaxConcurrent(999)).toBe(MAX_CONCURRENT_LIMIT);
  });
});

describe("saturatedIntervals", () => {
  it("N=1: cualquier cita satura el lugar", () => {
    const out = saturatedIntervals([iv([16, 0], [17, 0])], 1);
    expect(out).toEqual([iv([16, 0], [17, 0])]);
  });

  it("N=2: una sola cita no satura; dos traslapadas sí, solo en el traslape", () => {
    expect(saturatedIntervals([iv([16, 0], [17, 0])], 2)).toEqual([]);
    const out = saturatedIntervals([iv([15, 0], [17, 0]), iv([16, 0], [18, 0])], 2);
    expect(out).toEqual([iv([16, 0], [17, 0])]);
  });

  it("citas pegadas (una termina cuando empieza la otra) no se traslapan", () => {
    expect(saturatedIntervals([iv([15, 0], [16, 0]), iv([16, 0], [17, 0])], 2)).toEqual([]);
  });

  it("tres a la vez con N=2: el tramo saturado se une sin partirse", () => {
    const out = saturatedIntervals(
      [iv([15, 0], [17, 0]), iv([15, 30], [16, 30]), iv([16, 0], [18, 0])],
      2
    );
    expect(out).toEqual([iv([15, 30], [17, 0])]);
  });

  it("menos citas que el tope: nada", () => {
    expect(saturatedIntervals([iv([10, 0], [11, 0])], 3)).toEqual([]);
  });

  it("tope inválido: nada", () => {
    expect(saturatedIntervals([iv([10, 0], [11, 0])], 0)).toEqual([]);
  });
});

describe("overlapCount", () => {
  it("cuenta solo los traslapes reales", () => {
    const citas = [iv([15, 0], [16, 0]), iv([16, 0], [17, 0]), iv([16, 30], [17, 30])];
    expect(overlapCount(citas, at(16, 0), at(17, 0))).toBe(2);
    expect(overlapCount(citas, at(17, 30), at(18, 0))).toBe(0);
  });
});

describe("clusterSlotsByDay (agrupar citas)", () => {
  const slot = (h: number, m = 0, day = 13) => ({
    startUtc: at(h, m, day),
    endUtc: at(h + 1, m, day),
    label: `${h}:${m}`,
  });
  const opts = { timezone: MX, maxGapMinutes: 30 };

  it("con una cita a las 10, ofrece solo lo pegado a ella", () => {
    const slots = [slot(9), slot(11), slot(11, 30), slot(13), slot(17)];
    const out = clusterSlotsByDay(slots, [iv([10, 0], [11, 0])], opts);
    expect(out.map((s) => s.label)).toEqual(["9:0", "11:0", "11:30"]);
  });

  it("un día sin citas conserva todos sus horarios", () => {
    const slots = [slot(9), slot(13), slot(17)];
    expect(clusterSlotsByDay(slots, [iv([10, 0], [11, 0], 14)], opts)).toEqual(slots);
  });

  it("nunca deja un día vacío: si nada queda pegado, se ofrece todo", () => {
    const slots = [slot(15), slot(17)];
    const out = clusterSlotsByDay(slots, [iv([10, 0], [11, 0])], opts);
    expect(out).toEqual(slots);
  });

  it("decide día por día y respeta el orden", () => {
    const slots = [slot(9), slot(13), slot(9, 0, 14), slot(13, 0, 14)];
    const out = clusterSlotsByDay(slots, [iv([10, 0], [11, 0])], opts);
    // El 13 se agrupa (queda el de las 9); el 14 no tiene citas y se conserva entero.
    expect(out.map((s) => `${s.startUtc}`)).toEqual([slot(9).startUtc, slot(9, 0, 14).startUtc, slot(13, 0, 14).startUtc]);
  });

  it("sin citas ancla devuelve lo mismo", () => {
    const slots = [slot(9), slot(13)];
    expect(clusterSlotsByDay(slots, [], opts)).toBe(slots);
  });
});

describe("sharedPlaceOf / clusterGapFor", () => {
  const loc = (over: Partial<AgendaLocation>): AgendaLocation =>
    ({ id: "loc1", name: "Sillones", maxConcurrent: null, active: true, ...over }) as AgendaLocation;
  const pro = { locationId: "loc1" } as Pick<Professional, "locationId">;

  it("sin tope o sin ubicación = sin lugar compartido (todo igual que hoy)", () => {
    expect(sharedPlaceOf(pro, new Map([["loc1", loc({})]]))).toBeUndefined();
    expect(sharedPlaceOf({ locationId: null }, new Map([["loc1", loc({ maxConcurrent: 2 })]]))).toBeUndefined();
  });

  it("con tope, lo devuelve", () => {
    expect(sharedPlaceOf(pro, new Map([["loc1", loc({ maxConcurrent: 2 })]]))).toEqual({
      locationId: "loc1",
      maxConcurrent: 2,
      allowed: null,
    });
  });

  it("con lugares marcados, los pasa (solo los que existen en el lugar)", () => {
    const p = { locationId: "loc1", placeNumbers: [2, 5] } as Pick<Professional, "locationId" | "placeNumbers">;
    expect(sharedPlaceOf(p, new Map([["loc1", loc({ maxConcurrent: 2 })]]))?.allowed).toEqual([2]);
  });

  it("agrupar citas apagado = sin margen; encendido = al menos 30 min", () => {
    expect(clusterGapFor({ ...DEFAULT_CALENDAR_SETTINGS, clusterBookings: false })).toBeUndefined();
    expect(clusterGapFor({ ...DEFAULT_CALENDAR_SETTINGS, clusterBookings: true, slotMinutes: 15 })).toBe(30);
    expect(clusterGapFor({ ...DEFAULT_CALENDAR_SETTINGS, clusterBookings: true, slotMinutes: 45, bufferMinutes: 15 })).toBe(60);
  });
});

describe("placeFits (lugares concretos por persona)", () => {
  const b = (from: [number, number], to: [number, number], allowed: number[] | null) => ({
    ...iv(from, to),
    allowed,
  });

  it("dos personas que solo usan el sillón 2 NO caben juntas, aunque el 1 esté libre", () => {
    const elena = b([16, 0], [17, 0], [2]);
    const carla = b([16, 0], [17, 0], [2]);
    expect(placeFits([elena], carla, 2)).toBe(false);
  });

  it("una del sillón 1 y otra del 2 sí caben a la vez", () => {
    expect(placeFits([b([16, 0], [17, 0], [1])], b([16, 0], [17, 0], [2]), 2)).toBe(true);
  });

  it("quien usa cualquiera (1-2) cabe con la titular del 2 ocupando; no cabe si ambos lugares están tomados", () => {
    const melissa = b([16, 0], [17, 0], [1]);
    const elena = b([16, 0], [17, 0], [2]);
    expect(placeFits([elena], b([16, 0], [17, 0], null), 2)).toBe(true);
    expect(placeFits([melissa, elena], b([16, 0], [17, 0], null), 2)).toBe(false);
  });

  it("el acomodo se reacomoda: una flotante no estorba a quien llega después con lugar fijo", () => {
    // Flotante a las 16:00 puede ir al 1 o al 2; llega Carla (solo 2) y Marta (solo 1) a la misma hora: 3 en 2 lugares = no.
    const flotante = b([16, 0], [17, 0], null);
    const carla = b([16, 0], [17, 0], [2]);
    expect(placeFits([flotante], carla, 2)).toBe(true);
    expect(placeFits([flotante, carla], b([16, 0], [17, 0], [1]), 2)).toBe(false);
  });

  it("citas que no se encimen no cuentan (una termina cuando empieza la otra)", () => {
    expect(placeFits([b([15, 0], [16, 0], [2])], b([16, 0], [17, 0], [2]), 2)).toBe(true);
  });

  it("sin restricciones se comporta como el conteo simple", () => {
    const x = b([16, 0], [17, 0], null);
    expect(placeFits([x], x, 2)).toBe(true);
    expect(placeFits([x, x], x, 2)).toBe(false);
  });

  it("una cadena de citas que se encadenan por traslape se acomoda completa", () => {
    // Carla 15:00-16:30 (2), Flotante 16:00-17:00 (cualquiera): el flotante va al 1. Nueva Elena 16:15 (2) NO cabe con Carla.
    const carla = b([15, 0], [16, 30], [2]);
    const flotante = b([16, 0], [17, 0], null);
    expect(placeFits([carla, flotante], b([16, 15], [17, 15], [2]), 2)).toBe(false);
    expect(placeFits([carla, flotante], b([16, 30], [17, 30], [2]), 2)).toBe(true);
  });
});

describe("normalizePlaceNumbers", () => {
  it("limpia, ordena y respeta el máximo; vacío = cualquiera", () => {
    expect(normalizePlaceNumbers([2, 1, 2, "3", 9], 3)).toEqual([1, 2, 3]);
    expect(normalizePlaceNumbers([], 2)).toBeNull();
    expect(normalizePlaceNumbers([5], 2)).toBeNull();
    expect(normalizePlaceNumbers(null, 2)).toBeNull();
  });
});
