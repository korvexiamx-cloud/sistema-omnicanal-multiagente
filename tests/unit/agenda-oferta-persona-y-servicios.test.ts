import { describe, expect, it, vi } from "vitest";

/**
 * Dos casos que el agente resolvía mal al OFRECER horarios (Probar agente, clientes exigentes):
 *  - pedir a una persona que NO da ese servicio terminaba en «ya no tenemos horarios»: ahora se dice quién sí lo da;
 *  - pedir DOS servicios en una visita agendaba solo el primero y soltaba el otro sin avisar: ahora se le dice que es
 *    uno por cita y se pregunta con cuál empezar.
 * Sin BD: el motor de disponibilidad no se llega a consultar (las dos respuestas salen antes).
 */

const svc = (id: string, name: string, professionalIds: string[]) => ({
  id,
  name,
  durationMinutes: 60,
  professionalIds,
  active: true,
  extraMinutesPerPerson: 0,
  pricePerPerson: false,
  videoCall: false,
  catalogItemId: null,
});
const pro = (id: string, name: string) => ({ id, name, active: true, locationId: null, weeklyHours: null });

const SERVICES = [svc("s1", "Valoración dental", ["p_est"]), svc("s2", "Limpieza dental", ["p_est", "p_mel"]), svc("s3", "Corona o carilla dental", ["p_kar"])];
const PROS = [pro("p_est", "ESTEPHANY"), pro("p_mel", "MELISSA"), pro("p_kar", "KARLA"), pro("p_fer", "FERNANDA")];

vi.mock("@/server/agenda/settings", () => ({
  getSettings: async () => ({
    timezone: "America/Tijuana",
    weeklyHours: {},
    slotMinutes: 30,
    bufferMinutes: 0,
    minNoticeHours: 0,
    maxDaysAhead: 30,
    clusterBookings: false,
  }),
}));
vi.mock("@/server/agenda/availability", () => ({
  computeAvailabilityFor: async () => [],
  computeLocationAvailability: async () => [],
  getBookingAssignMode: async () => "menos_citas_dia",
  lastProfessionalOfContact: async () => null,
  settingsForPro: (s: unknown) => s,
  mergeProSlots: (s: unknown[]) => s,
}));
vi.mock("@/server/agenda/resources", async (orig) => {
  const real = await orig<typeof import("@/server/agenda/resources")>();
  return {
    ...real,
    listServices: async () => SERVICES,
    listProfessionals: async () => PROS,
    listLocations: async () => [],
  };
});
vi.mock("@/server/agenda/service", () => ({
  BookingError: class extends Error {},
  cancelForConversation: async () => null,
  createSessionBooking: async () => null,
  describeBooking: async () => null,
  findLastPastSession: async () => null,
  findNextActiveSession: async () => null,
  rescheduleForConversation: async () => null,
}));
vi.mock("@/server/agenda/offers", () => ({ replaceOffers: async () => {} }));
vi.mock("@/server/agenda/out-of-range", () => ({ noteOutOfRangeAttempt: async () => {} }));
vi.mock("@/server/team/card", () => ({ professionalPhotoFor: async () => null }));
vi.mock("@/lib/db", async (orig) => {
  const real = await orig<typeof import("@/lib/db")>();
  const chain = () => {
    const c: Record<string, unknown> = {
      from: () => c,
      leftJoin: () => c,
      where: () => c,
      orderBy: () => c,
      limit: () => Promise.resolve([]),
      then: (res: (v: unknown[]) => unknown) => Promise.resolve([]).then(res),
    };
    return c;
  };
  return { ...real, getDb: () => ({ select: () => chain() }) };
});

import { offerSlots } from "@/server/agenda/agent";

const base = { organizationId: "org_1", conversationId: "cv_1" };

describe("offerSlots: persona que no da el servicio", () => {
  it("dice quién sí lo da, en vez de «no hay horarios»", async () => {
    const turn = await offerSlots({
      ...base,
      service: "Corona o carilla dental",
      professional: "FERNANDA",
      customerTexts: ["Quiero una corona dental mañana a las 11:00 con FERNANDA."],
    });
    expect(turn.ok).toBe(false);
    expect(turn.text).toContain("FERNANDA no atiende Corona o carilla dental");
    expect(turn.text).toContain("➡️ KARLA");
    expect(turn.text).not.toContain("➡️ ESTEPHANY");
  });
});

describe("offerSlots: dos servicios en una misma petición", () => {
  it("avisa que es uno por cita y pregunta con cuál empezar (no suelta uno en silencio)", async () => {
    const turn = await offerSlots({
      ...base,
      service: "Valoración dental",
      customerTexts: ["En una sola visita quiero limpieza dental y también valoración dental, mañana a las 14:00"],
    });
    expect(turn.ok).toBe(false);
    expect(turn.text.startsWith("¿Qué servicio te gustaría agendar?")).toBe(true);
    expect(turn.text).toContain("un servicio por cita");
    expect(turn.text).toContain("➡️ Valoración dental");
    expect(turn.text).toContain("➡️ Limpieza dental");
    expect(turn.text).not.toContain("Corona");
  });
});
