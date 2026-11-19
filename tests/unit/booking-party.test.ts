import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Varias personas en una cita: el motor valida el hueco con la duración TOTAL (la del servicio más lo que suma cada
 * persona extra) y guarda cuántas van y quiénes. La suma/multiplicación en sí está probada en agenda-party.test.ts;
 * aquí se fija el cableado en `createSessionBooking`. El INSERT se corta a propósito con un error: lo que importa es lo
 * que se le pidió a la base y con qué duración se buscó el hueco.
 */

const settings = {
  weeklyHours: { wed: [{ start: "09:00", end: "18:00" }] },
  slotMinutes: 30,
  bufferMinutes: 0,
  minNoticeHours: 0,
  maxDaysAhead: 7,
  timezone: "America/Mexico_City",
  connector: "enlace-fijo" as const,
  meetingLink: "https://meet.ejemplo.com/sala",
};

const SLOT = "2026-08-05T15:00:00.000Z";

let service = {
  id: "svc_1",
  name: "Servicio A",
  durationMinutes: 60,
  catalogItemId: null as string | null,
  professionalIds: [] as string[],
  active: true,
  extraMinutesPerPerson: 60,
  pricePerPerson: true,
};

const findSlotForAny = vi.fn(async (..._args: unknown[]) => ({
  slot: { startUtc: SLOT, endUtc: "…", label: "mié 5 ago, 09:00" },
  professionalId: null,
}));

vi.mock("@/server/agenda/settings", () => ({ getSettings: async () => settings }));
vi.mock("@/server/agenda/availability", () => ({
  findSlot: async () => null,
  findSlotForAny: (...args: unknown[]) => findSlotForAny(...args),
  computeAvailability: async () => [],
  computeAvailabilityFor: async () => [],
}));
vi.mock("@/server/agenda/resources", () => ({
  listServices: async () => [service],
  listLocations: async () => [],
  listProfessionals: async () => [],
  getProfessional: async () => null,
  matchByName: () => null,
}));
vi.mock("@/server/agenda/connectors", () => ({
  bindConnector: async () => ({}),
  markConnectorAuthError: async () => {},
}));
vi.mock("@/server/leads/stage-history", () => ({ moveLeadToStage: async () => ({ ok: true }) }));
vi.mock("@/server/events/bus", () => ({ publish: () => {} }));

const selectRows: unknown[][] = [];
const attempted: Record<string, unknown>[] = [];

function chain(rows: unknown[]) {
  const c: Record<string, unknown> = {};
  for (const m of ["from", "where", "orderBy", "leftJoin", "innerJoin"]) c[m] = () => c;
  c.limit = () => Promise.resolve(rows);
  return c;
}

/** El motor escribe dentro de `db.transaction`: el doble la ejecuta sobre el mismo objeto y el candado asesor no hace nada. */
function withTx<T extends object>(db: T): T {
  const d = db as Record<string, unknown>;
  d.transaction = async (fn: (tx: unknown) => unknown) => fn(d);
  d.execute = async () => [];
  return db;
}

vi.mock("@/lib/db", () => ({
  getDb: () =>
    withTx({
    select: () => chain(selectRows.shift() ?? []),
    insert: () => ({
      values: (v: Record<string, unknown>) => ({
        returning: () => {
          attempted.push(v);
          return Promise.reject(Object.assign(new Error("corte intencional"), { code: "23503" }));
        },
      }),
    }),
    }),
  schema: {
    booking: {
      id: "id",
      organizationId: "organizationId",
      contactId: "contactId",
      kind: "kind",
      isTest: "isTest",
      status: "status",
      scheduledAt: "scheduledAt",
    },
    conversation: { organizationId: "organizationId", id: "id" },
    contact: { organizationId: "organizationId", id: "id", name: "name" },
    lead: { organizationId: "organizationId", contactId: "contactId" },
    pipelineStage: { organizationId: "organizationId" },
    offeredSlot: {},
  },
}));

function prime() {
  // sin conversación (camino manual): 1) nombre del contacto, 2) cita activa (ninguna), 3) lead
  selectRows.push([{ name: "Ana" }]);
  selectRows.push([]);
  selectRows.push([{ id: "ld_1" }]);
}

describe("cita de varias personas en el motor", () => {
  beforeEach(() => {
    selectRows.length = 0;
    attempted.length = 0;
    findSlotForAny.mockClear();
    service = { ...service, durationMinutes: 60, extraMinutesPerPerson: 60 };
  });

  it("con 2 personas el hueco se busca con la duración TOTAL y se guarda quiénes van", async () => {
    const { createSessionBooking } = await import("@/server/agenda/service");
    prime();

    await expect(
      createSessionBooking({
        organizationId: "org_1",
        contactId: "ct_1",
        startUtc: SLOT,
        source: "manual",
        serviceId: "svc_1",
        partySize: 2,
        companions: "  Luis  ",
        requireOffer: false,
      })
    ).rejects.toMatchObject({ code: "23503" });

    const opts = findSlotForAny.mock.calls[0]?.[2] as { service: { durationMinutes: number } };
    expect(opts.service.durationMinutes).toBe(120);
    expect(attempted[0]).toMatchObject({ durationMinutes: 120, partySize: 2, companions: "Luis" });
  });

  it("si el servicio no suma minutos por persona, el grupo no alarga la cita (pero queda registrado)", async () => {
    service = { ...service, extraMinutesPerPerson: 0 };
    const { createSessionBooking } = await import("@/server/agenda/service");
    prime();

    await expect(
      createSessionBooking({
        organizationId: "org_1",
        contactId: "ct_1",
        startUtc: SLOT,
        source: "manual",
        serviceId: "svc_1",
        partySize: 3,
        requireOffer: false,
      })
    ).rejects.toMatchObject({ code: "23503" });

    const opts = findSlotForAny.mock.calls[0]?.[2] as { service: { durationMinutes: number } };
    expect(opts.service.durationMinutes).toBe(60);
    expect(attempted[0]).toMatchObject({ durationMinutes: 60, partySize: 3, companions: null });
  });

  it("una sola persona queda como siempre (1 persona, sin acompañantes)", async () => {
    const { createSessionBooking } = await import("@/server/agenda/service");
    prime();

    await expect(
      createSessionBooking({
        organizationId: "org_1",
        contactId: "ct_1",
        startUtc: SLOT,
        source: "manual",
        serviceId: "svc_1",
        requireOffer: false,
      })
    ).rejects.toMatchObject({ code: "23503" });

    expect(attempted[0]).toMatchObject({ durationMinutes: 60, partySize: 1, companions: null });
  });
});
