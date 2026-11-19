import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Primera visita: el cliente NUEVO pasa primero con el grupo que el negocio eligió (se turnan, una y una); si lo
 * RECOMENDARON con alguien y lo dice, se respeta. Sin vocabulario de giro. Sin BD: la base se sustituye por dobles.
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

const PROS = [pro("p_mel", "MELISSA"), pro("p_fer", "FERNANDA"), pro("p_kar", "KARLA"), pro("p_est", "ESTEPHANY")];
const SERVICES = [svc("s1", "Valoración", [])];

const firstVisit = { pool: ["p_mel", "p_fer"], isFirst: true };
const availabilityCalls: Record<string, unknown>[] = [];

vi.mock("@/server/agenda/settings", () => ({
  getSettings: async () => ({ timezone: "America/Tijuana", weeklyHours: {}, slotMinutes: 30, bufferMinutes: 0, minNoticeHours: 0, maxDaysAhead: 30, clusterBookings: false }),
}));
vi.mock("@/server/agenda/availability", () => ({
  computeAvailabilityFor: async (_org: string, opts: Record<string, unknown>) => {
    availabilityCalls.push(opts);
    return [];
  },
  computeLocationAvailability: async () => [],
  getBookingAssignMode: async () => "menos_citas_dia",
  lastProfessionalOfContact: async () => null,
  settingsForPro: (s: unknown) => s,
  mergeProSlots: (s: unknown[]) => s,
}));
vi.mock("@/server/agenda/resources", async (orig) => {
  const real = await orig<typeof import("@/server/agenda/resources")>();
  return { ...real, listServices: async () => SERVICES, listProfessionals: async () => PROS, listLocations: async () => [] };
});
vi.mock("@/server/agenda/first-visit", async (orig) => {
  const real = await orig<typeof import("@/server/agenda/first-visit")>();
  return { ...real, getFirstVisitPool: async () => firstVisit.pool, isFirstVisit: async () => firstVisit.isFirst };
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
      limit: () => Promise.resolve([{ isTest: false, contactId: "ct_1" }]),
      then: (res: (v: unknown[]) => unknown) => Promise.resolve([]).then(res),
    };
    return c;
  };
  return { ...real, getDb: () => ({ select: () => chain() }) };
});

import { offerSlots } from "@/server/agenda/agent";
import { firstVisitRedirectText, joinNames, pickFirstVisitProfessional, recommendedProfessional } from "@/server/agenda/first-visit";

const base = { organizationId: "org_1", conversationId: "cv_1" };

beforeEach(() => {
  availabilityCalls.length = 0;
  firstVisit.pool = ["p_mel", "p_fer"];
  firstVisit.isFirst = true;
});

describe("recommendedProfessional: «me recomendaron con…»", () => {
  const names = PROS.map((p) => p.name);
  it.each([
    ["Hola, me recomendaron con Karla", "KARLA"],
    ["Mi prima me recomendó a la doctora Estephany", "ESTEPHANY"],
    ["vengo recomendada por mi amiga, quiero con KARLA", "KARLA"],
    ["me mandaron con Melissa", "MELISSA"],
  ])("%s → %s", (t, who) => expect(recommendedProfessional([t], names)).toBe(who));

  it("nombrar a alguien SIN decir que lo recomendaron no cuenta", () => {
    expect(recommendedProfessional(["quiero cita con Karla"], names)).toBeNull();
    expect(recommendedProfessional(["me recomendaron la clínica"], names)).toBeNull();
  });
  it("la recomendación puede estar en un mensaje anterior; gana el más nuevo", () => {
    expect(recommendedProfessional(["sí, mañana", "me recomendaron con Karla"], names)).toBe("KARLA");
    expect(recommendedProfessional(["me recomendaron con Estephany", "me recomendaron con Karla"], names)).toBe("ESTEPHANY");
  });
  it("dos personas nombradas en la misma recomendación no se adivinan", () => {
    expect(recommendedProfessional(["me recomendaron con Karla y con Estephany"], names)).toBeNull();
  });
});

describe("pickFirstVisitProfessional: una y una", () => {
  const pool = ["p_mel", "p_fer"];
  it("al que lleva más tiempo sin cliente nuevo; quien nunca ha recibido, primero", () => {
    expect(pickFirstVisitProfessional(["p_mel", "p_fer"], pool, new Map([["p_mel", 200], ["p_fer", 100]]))).toBe("p_fer");
    expect(pickFirstVisitProfessional(["p_mel", "p_fer"], pool, new Map([["p_mel", 100]]))).toBe("p_fer");
  });
  it("a igual, el orden del grupo; y solo entre los libres del grupo", () => {
    expect(pickFirstVisitProfessional(["p_mel", "p_fer"], pool, new Map())).toBe("p_mel");
    expect(pickFirstVisitProfessional(["p_fer", "p_kar"], pool, new Map())).toBe("p_fer");
    expect(pickFirstVisitProfessional(["p_kar"], pool, new Map())).toBeNull();
  });
  it("alternan: quien recibió al último cliente nuevo pasa a ser el siguiente en la fila", () => {
    const last = new Map<string, number>();
    const order: string[] = [];
    for (let t = 1; t <= 4; t++) {
      const id = pickFirstVisitProfessional(["p_mel", "p_fer"], pool, last)!;
      order.push(id);
      last.set(id, t);
    }
    expect(order).toEqual(["p_mel", "p_fer", "p_mel", "p_fer"]);
  });
});

describe("textos", () => {
  it("joinNames", () => {
    expect(joinNames(["A"])).toBe("A");
    expect(joinNames(["A", "B"])).toBe("A y B");
    expect(joinNames(["A", "B", "C"])).toBe("A, B y C");
  });
  it("el aviso nombra al grupo y deja abierta la recomendación", () => {
    const t = firstVisitRedirectText(["MELISSA", "FERNANDA"]);
    expect(t).toContain("MELISSA y FERNANDA");
    expect(t).toContain("recomendó");
  });
});

describe("offerSlots con grupo de primera visita", () => {
  it("cliente nuevo sin pedir a nadie: solo se miran las personas del grupo", async () => {
    await offerSlots({ ...base, customerTexts: ["Quiero una valoración mañana"] });
    expect(availabilityCalls[0]?.onlyProfessionalIds).toEqual(["p_mel", "p_fer"]);
    expect(availabilityCalls[0]?.professionalId).toBeNull();
    // Los horarios «más cercanos» que se ofrecen si ese día no hay lugar también son solo del grupo.
    expect(availabilityCalls.every((c) => JSON.stringify(c.onlyProfessionalIds) === JSON.stringify(["p_mel", "p_fer"]))).toBe(true);
  });

  it("cliente nuevo que pide a alguien fuera del grupo sin recomendación: se le explica y no se agenda", async () => {
    const turn = await offerSlots({ ...base, professional: "KARLA", customerTexts: ["Quiero cita con Karla"] });
    expect(turn.ok).toBe(false);
    expect(turn.text).toContain("MELISSA y FERNANDA");
    expect(availabilityCalls).toHaveLength(0);
  });

  it("cliente nuevo recomendado con alguien: se respeta a esa persona", async () => {
    await offerSlots({ ...base, customerTexts: ["Me recomendaron con Karla, quiero una valoración"] });
    expect(availabilityCalls[0]?.professionalId).toBe("p_kar");
    expect(availabilityCalls[0]?.onlyProfessionalIds).toBeUndefined();
  });

  it("cliente nuevo que pide a alguien DEL grupo: se respeta", async () => {
    await offerSlots({ ...base, professional: "FERNANDA", customerTexts: ["Quiero con Fernanda"] });
    expect(availabilityCalls[0]?.professionalId).toBe("p_fer");
  });

  it("cliente que ya había venido: la regla no aplica", async () => {
    firstVisit.isFirst = false;
    const turn = await offerSlots({ ...base, professional: "KARLA", customerTexts: ["Quiero cita con Karla"] });
    expect(turn.text).not.toContain("primera visita");
    expect(availabilityCalls[0]?.professionalId).toBe("p_kar");
    expect(availabilityCalls[0]?.onlyProfessionalIds).toBeUndefined();
  });

  it("negocio sin grupo configurado: todo como siempre", async () => {
    firstVisit.pool = [];
    await offerSlots({ ...base, customerTexts: ["Quiero una valoración mañana"] });
    expect(availabilityCalls[0]?.onlyProfessionalIds).toBeUndefined();
  });
});
