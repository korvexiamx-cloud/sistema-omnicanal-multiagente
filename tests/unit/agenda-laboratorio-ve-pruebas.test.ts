import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { computeAvailability, findSlotForAny } from "@/server/agenda/availability";
import { DEFAULT_CALENDAR_SETTINGS } from "@/server/agenda/settings";

/**
 * Laboratorio (Probar agente): los clientes simulados deben verse ENTRE SÍ, o no hay forma de probar traslapes, sillas
 * ni reparto. Con `includeTest` las citas de prueba cuentan como ocupadas; sin él (todo lo real) NUNCA ocupan la
 * agenda. Sin BD: el doble de `getDb` anota el SQL de cada consulta y contesta vacío.
 */

const queries: string[] = [];
const dialect = new PgDialect();

vi.mock("@/lib/db", async (orig) => {
  const real = await orig<typeof import("@/lib/db")>();
  const chain = () => {
    const c: Record<string, unknown> = {
      from: () => c,
      where: (cond: Parameters<PgDialect["sqlToQuery"]>[0]) => {
        queries.push(dialect.sqlToQuery(cond).sql);
        return c;
      },
      groupBy: () => c,
      orderBy: () => c,
      limit: () => Promise.resolve([]),
      then: (res: (v: unknown[]) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve([]).then(res, rej),
    };
    return c;
  };
  return { ...real, getDb: () => ({ select: () => chain() }) };
});
vi.mock("@/server/agenda/resources", () => ({
  listProfessionals: async () => [{ id: "p1", name: "A", locationId: null, active: true }, { id: "p2", name: "B", locationId: null, active: true }],
  listLocations: async () => [],
  professionalsForService: (pros: unknown[]) => pros,
}));

const settings = { ...DEFAULT_CALENDAR_SETTINGS, timezone: "America/Mexico_City", minNoticeHours: 0, maxDaysAhead: 7 };
const NOW = new Date("2026-08-03T12:00:00.000Z");

const bookingQueries = () => queries.filter((q) => q.includes('"booking"'));
const filtersTests = (q: string) => q.includes('"is_test"');

describe("includeTest: las citas de prueba ocupan solo dentro del Laboratorio", () => {
  beforeEach(() => {
    queries.length = 0;
  });

  it("disponibilidad real: las citas de prueba se ignoran (como siempre)", async () => {
    await computeAvailability("org_1", { settings, now: NOW, fromISO: "2026-08-05", toISO: "2026-08-05" });
    const qs = bookingQueries();
    expect(qs.length).toBeGreaterThan(0);
    expect(qs.every(filtersTests)).toBe(true);
  });

  it("disponibilidad del Laboratorio: las citas de prueba SÍ ocupan", async () => {
    await computeAvailability("org_1", { settings, now: NOW, fromISO: "2026-08-05", toISO: "2026-08-05", includeTest: true });
    const qs = bookingQueries();
    expect(qs.length).toBeGreaterThan(0);
    expect(qs.some(filtersTests)).toBe(false);
  });

  it("confirmar real vs. Laboratorio: el reparto entre personas filtra igual que la oferta", async () => {
    const when = "2026-08-05T16:00:00.000Z";
    await findSlotForAny("org_1", when, { settings, now: NOW });
    const real = bookingQueries();
    expect(real.length).toBeGreaterThan(0);
    expect(real.every(filtersTests)).toBe(true);

    queries.length = 0;
    await findSlotForAny("org_1", when, { settings, now: NOW, includeTest: true });
    const lab = bookingQueries();
    expect(lab.length).toBeGreaterThan(0);
    expect(lab.some(filtersTests)).toBe(false);
  });
});
