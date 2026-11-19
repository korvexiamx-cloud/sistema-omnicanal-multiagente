import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Auditoría de la agenda, en el motor (`service.ts`): reservar un LUGAR no dispara la regla «una sola cita activa»
 * ni crea reunión virtual, el contacto y los recursos tienen que ser de la organización, y reagendar no cambia de lugar.
 */

const settings = {
  weeklyHours: { wed: [{ start: "09:00", end: "18:00" }] },
  slotMinutes: 30,
  bufferMinutes: 0,
  minNoticeHours: 0,
  maxDaysAhead: 7,
  timezone: "America/Mexico_City",
  connector: "google" as const,
  meetingLink: null,
};

const SLOT = "2026-08-05T15:00:00.000Z";
const SALON = {
  id: "loc_1",
  name: "Salón 1",
  bookable: true,
  active: true,
  capacity: null,
  rentalMinutes: [60],
  rentalStepMinutes: 30,
  hourlyPriceCents: null,
  priceCurrency: "MXN",
  locationId: null,
};

let offers: Record<string, unknown>[] = [];
const bindConnector = vi.fn(async () => ({ createMeeting: async () => ({ externalId: "x", joinUrl: "https://meet.test/x" }) }));
const replaceOffers = vi.fn(async (..._a: unknown[]) => {});

vi.mock("@/server/agenda/settings", () => ({ getSettings: async () => settings }));
vi.mock("@/server/agenda/availability", () => ({
  findSlot: async () => ({ startUtc: SLOT, endUtc: "…", label: "mié 5 ago, 09:00" }),
  findSlotForAny: async () => ({ slot: { startUtc: SLOT, endUtc: "…", label: "mié 5 ago, 09:00" }, professionalId: null }),
  findSlotForLocation: async () => ({ startUtc: SLOT, endUtc: "…", label: "mié 5 ago, 09:00" }),
  computeAvailability: async () => [],
  computeAvailabilityFor: async () => [{ startUtc: "2026-08-05T16:00:00.000Z", endUtc: "…", label: "mié 5 ago, 10:00", professionalId: null }],
  computeLocationAvailability: async () => [],
}));
vi.mock("@/server/agenda/resources", () => ({
  listServices: async () => [],
  listLocations: async () => [SALON],
  listProfessionals: async () => [],
  getProfessional: async () => null,
  matchByName: () => null,
  professionalsForService: () => [],
}));
vi.mock("@/server/agenda/offers", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/agenda/offers")>();
  return { ...original, getOffers: async () => offers, replaceOffers, clearOffers: async () => {} };
});
vi.mock("@/server/agenda/connectors", () => ({ bindConnector, markConnectorAuthError: async () => {} }));
vi.mock("@/server/agenda/gcal/import", () => ({ refreshForLocation: async () => {}, refreshForProfessional: async () => {} }));
vi.mock("@/server/leads/stage-history", () => ({ moveLeadToStage: async () => ({ ok: true }) }));
vi.mock("@/server/events/bus", () => ({ publish: () => {} }));

const selectRows: unknown[][] = [];
let insertThrows: unknown = null;
const inserted: Record<string, unknown>[] = [];

function chain(rows: unknown[]) {
  const c: Record<string, unknown> = {};
  for (const m of ["from", "where", "orderBy", "leftJoin", "innerJoin"]) c[m] = () => c;
  c.limit = () => Promise.resolve(rows);
  return c;
}

vi.mock("@/lib/db", () => {
  const db: Record<string, unknown> = {
    select: () => chain(selectRows.shift() ?? []),
    insert: () => ({
      values: (v: Record<string, unknown>) => ({
        returning: () => {
          if (insertThrows) return Promise.reject(insertThrows);
          inserted.push(v);
          return Promise.resolve([{ ...v, scheduledAt: new Date(SLOT), meetingLink: null, linkPending: false, externalRef: null }]);
        },
      }),
    }),
    update: () => ({ set: () => ({ where: () => ({ returning: () => Promise.resolve([]) }) }) }),
    execute: async () => [],
  };
  db.transaction = async (fn: (tx: unknown) => unknown) => fn(db);
  return {
    getDb: () => db,
    schema: {
      booking: {
        id: "id",
        organizationId: "organizationId",
        contactId: "contactId",
        kind: "kind",
        isTest: "isTest",
        status: "status",
        scheduledAt: "scheduledAt",
        locationId: "locationId",
        professionalId: "professionalId",
      },
      conversation: { organizationId: "organizationId", id: "id" },
      contact: { organizationId: "organizationId", id: "id", name: "name" },
      lead: { organizationId: "organizationId", contactId: "contactId" },
      pipelineStage: { organizationId: "organizationId" },
      agendaProfessional: { organizationId: "organizationId", id: "id" },
      agendaLocation: { organizationId: "organizationId", id: "id" },
      offeredSlot: {},
    },
  };
});

const BASE = { organizationId: "org_1", startUtc: SLOT, source: "manual" as const, requireOffer: false };

describe("reservar un LUGAR", () => {
  beforeEach(() => {
    selectRows.length = 0;
    inserted.length = 0;
    insertThrows = null;
    offers = [];
    bindConnector.mockClear();
    replaceOffers.mockClear();
  });

  it("no choca con la regla «una sola cita activa»: quien ya tiene cita con una persona puede reservar un salón", async () => {
    const { createSessionBooking } = await import("@/server/agenda/service");
    // 1) nombre del contacto, 2) el lead. La consulta de «cita activa» NO se hace con un lugar.
    selectRows.push([{ name: "Ana" }]);
    selectRows.push([{ id: "ld_1" }]);
    const r = await createSessionBooking({ ...BASE, contactId: "ct_1", locationId: "loc_1" });
    expect(r.locationName).toBe("Salón 1");
    expect(inserted[0]).toMatchObject({ locationId: "loc_1", professionalId: null });
  });

  it("es presencial: no se crea reunión virtual", async () => {
    const { createSessionBooking } = await import("@/server/agenda/service");
    selectRows.push([{ name: "Ana" }]);
    selectRows.push([{ id: "ld_1" }]);
    const r = await createSessionBooking({ ...BASE, contactId: "ct_1", locationId: "loc_1" });
    expect(bindConnector).not.toHaveBeenCalled();
    expect(r.meetingLink).toBeNull();
    expect(r.linkPending).toBe(false);
  });

  it("con una persona (sin lugar) la regla sigue en pie", async () => {
    const { createSessionBooking } = await import("@/server/agenda/service");
    selectRows.push([{ name: "Ana" }]);
    selectRows.push([{ id: "bk_viejo", scheduledAt: new Date("2026-08-06T15:00:00.000Z") }]);
    await expect(createSessionBooking({ ...BASE, contactId: "ct_1" })).rejects.toMatchObject({ code: "already_booked" });
    expect(inserted).toHaveLength(0);
  });
});

describe("el contacto y los recursos son de la organización", () => {
  beforeEach(() => {
    selectRows.length = 0;
    inserted.length = 0;
  });

  it("un contactId de otra organización es not_found y no se crea nada", async () => {
    const { createSessionBooking } = await import("@/server/agenda/service");
    selectRows.push([]); // el contacto no existe en ESTA organización
    await expect(createSessionBooking({ ...BASE, contactId: "ct_ajeno" })).rejects.toMatchObject({ code: "not_found" });
    expect(inserted).toHaveLength(0);
  });

  it("un bloqueo de una persona de otra organización es not_found", async () => {
    const { createBlock } = await import("@/server/agenda/service");
    selectRows.push([]);
    await expect(
      createBlock({ organizationId: "org_1", startUtc: SLOT, durationMinutes: 60, professionalId: "pro_ajeno" })
    ).rejects.toMatchObject({ code: "not_found" });
    expect(inserted).toHaveLength(0);
  });

  it("un bloqueo de un lugar de otra organización es not_found", async () => {
    const { createBlock } = await import("@/server/agenda/service");
    selectRows.push([]);
    await expect(
      createBlock({ organizationId: "org_1", startUtc: SLOT, durationMinutes: 60, locationId: "loc_ajeno" })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("un bloqueo de una persona propia se crea", async () => {
    const { createBlock } = await import("@/server/agenda/service");
    selectRows.push([{ id: "pro_1" }]);
    const b = await createBlock({ organizationId: "org_1", startUtc: SLOT, durationMinutes: 60, professionalId: "pro_1" });
    expect(b.professionalId).toBe("pro_1");
  });
});

describe("reagendar por conversación", () => {
  beforeEach(() => {
    selectRows.length = 0;
    offers = [];
  });

  it("si lo ofrecido es de otro lugar que la reserva actual, se rechaza con invalid", async () => {
    const { rescheduleForConversation } = await import("@/server/agenda/service");
    offers = [{ startUtc: SLOT, label: "mié 5 ago, 09:00", locationId: "loc_2" }];
    selectRows.push([{ contactId: "ct_1" }]); // conversación
    selectRows.push([{ id: "bk_1", locationId: "loc_1" }]); // próxima cita activa
    await expect(
      rescheduleForConversation({ organizationId: "org_1", conversationId: "cv_1", startUtc: SLOT })
    ).rejects.toMatchObject({ code: "invalid" });
  });

  it("si lo ofrecido es de una persona y la cita es de un lugar, también", async () => {
    const { rescheduleForConversation } = await import("@/server/agenda/service");
    offers = [{ startUtc: SLOT, label: "mié 5 ago, 09:00", professionalId: "pro_1" }];
    selectRows.push([{ contactId: "ct_1" }]);
    selectRows.push([{ id: "bk_1", locationId: "loc_1" }]);
    await expect(
      rescheduleForConversation({ organizationId: "org_1", conversationId: "cv_1", startUtc: SLOT })
    ).rejects.toMatchObject({ code: "invalid" });
  });
});

describe("al ocuparse el hueco se conservan las personas de la oferta", () => {
  it("las alternativas frescas llevan el partySize del grupo", async () => {
    const { createSessionBooking } = await import("@/server/agenda/service");
    selectRows.length = 0;
    insertThrows = { code: "23505" };
    selectRows.push([{ name: "Ana" }], [], [{ id: "ld_1" }]);
    const err = await createSessionBooking({ ...BASE, contactId: "ct_1", partySize: 3 }).catch((e) => e);
    insertThrows = null;
    expect(err.code).toBe("slot_taken");
    expect(err.slots[0]).toMatchObject({ partySize: 3 });
  });
});
