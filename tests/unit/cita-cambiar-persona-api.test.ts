import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * PATCH /api/bookings/[id] con `action: "reschedule"` ahora acepta `professionalId`: pasar la cita a OTRA persona
 * (misma hora si no se manda otra). Las reglas (servicio, horario, traslape, silla) las aplica `rescheduleBooking`
 * y están probadas con una base real aparte; aquí se prueba el contrato del endpoint.
 */

const SCHEDULED = new Date("2026-11-02T18:00:00.000Z");
const reschedule = vi.fn(async (_input: unknown) => ({ booking: { id: "bk_1" }, label: "lun 2 nov, 10:00" }));

vi.mock("@/lib/api", () => ({
  apiError: (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status }),
  parseBody: async (req: Request, schema: { safeParse: (v: unknown) => { success: boolean; data?: unknown } }) => {
    const r = schema.safeParse(await req.json());
    return r.success ? { ok: true, data: r.data } : { ok: false, response: Response.json({ error: "invalid" }, { status: 400 }) };
  },
  withCapability: (_cap: string, handler: (s: unknown, req: Request, ctx: unknown) => Promise<Response>) =>
    (req: Request, ctx: unknown) => handler({ organizationId: "org_1", userId: "u_1" }, req, ctx),
}));
vi.mock("@/server/agenda/flag", () => ({ agendaEnabled: () => true, agendaDisabledResponse: () => new Response("off", { status: 404 }) }));
vi.mock("@/server/agenda/service", () => ({
  cancelBooking: vi.fn(),
  deleteBooking: vi.fn(),
  markBookingStatus: vi.fn(),
  rescheduleBooking: (input: unknown) => reschedule(input),
  retryMeetingLink: vi.fn(),
}));
vi.mock("@/server/agenda/http", () => ({
  bookingErrorResponse: (e: unknown) => Response.json({ error: { message: (e as Error).message } }, { status: 409 }),
}));
vi.mock("@/server/agenda/contact-notice", () => ({ noticeContactOfBookingChange: vi.fn(async () => ({ sent: false })) }));
vi.mock("@/server/agenda/access", () => ({ canManageBooking: async () => true }));
vi.mock("@/server/agenda/settings", () => ({ getSettings: async () => ({ timezone: "America/Tijuana" }) }));
vi.mock("@/server/audit/log", () => ({ logAudit: vi.fn(async () => {}) }));
vi.mock("@/server/audit/describe", () => ({ bookingAuditInfo: async () => ({ contactId: "ct_1", when: "x", service: "Servicio" }) }));
vi.mock("@/server/roles/service", () => ({ can: async () => true }));
vi.mock("@/server/payments/flag", () => ({ pagosEnabled: () => false }));
vi.mock("@/server/agenda/close-booking", () => ({ registerSaleForBooking: vi.fn() }));
vi.mock("@/lib/db", async (orig) => {
  const real = await orig<typeof import("@/lib/db")>();
  const chain: Record<string, unknown> = {
    from: () => chain,
    where: () => chain,
    limit: () => Promise.resolve([{ scheduledAt: SCHEDULED }]),
  };
  return { ...real, getDb: () => ({ select: () => chain }) };
});

import { PATCH } from "@/app/api/bookings/[id]/route";

const call = (body: unknown) =>
  PATCH(new Request("http://x/api/bookings/bk_1", { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ id: "bk_1" }) } as never);

beforeEach(() => reschedule.mockClear());

describe("reprogramar: pasar la cita a otra persona", () => {
  it("solo la persona: la cita conserva su hora", async () => {
    const res = await call({ action: "reschedule", professionalId: "apro_2" });
    expect(res.status).toBe(200);
    expect(reschedule).toHaveBeenCalledWith(expect.objectContaining({ bookingId: "bk_1", professionalId: "apro_2", startUtc: SCHEDULED.toISOString() }));
  });

  it("persona y nueva hora: se manda la hora que se pidió", async () => {
    const res = await call({ action: "reschedule", professionalId: "apro_2", startUtc: "2026-11-03T20:00:00.000Z" });
    expect(res.status).toBe(200);
    expect(reschedule).toHaveBeenCalledWith(expect.objectContaining({ professionalId: "apro_2", startUtc: "2026-11-03T20:00:00.000Z" }));
  });

  it("persona + día y hora de pared: se convierte a la zona del negocio", async () => {
    await call({ action: "reschedule", professionalId: "apro_2", day: "2026-11-03", time: "10:00" });
    expect(reschedule).toHaveBeenCalledWith(expect.objectContaining({ professionalId: "apro_2", startUtc: "2026-11-03T18:00:00.000Z" }));
  });

  it("sin persona: se mueve de hora como siempre (professionalId nulo)", async () => {
    await call({ action: "reschedule", day: "2026-11-03", time: "11:00" });
    expect(reschedule).toHaveBeenCalledWith(expect.objectContaining({ professionalId: null, startUtc: "2026-11-03T19:00:00.000Z" }));
  });

  it("sin hora ni persona: pide los datos", async () => {
    const res = await call({ action: "reschedule" });
    expect(res.status).toBe(422);
    expect(reschedule).not.toHaveBeenCalled();
  });

  it("si el motor rechaza el cambio (servicio, horario, traslape, silla), el mensaje llega tal cual", async () => {
    reschedule.mockRejectedValueOnce(new Error("Esa persona no atiende este servicio"));
    const res = await call({ action: "reschedule", professionalId: "apro_9" });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { message: string } }).error.message).toBe("Esa persona no atiende este servicio");
  });
});
