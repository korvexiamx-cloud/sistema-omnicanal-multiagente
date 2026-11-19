import { beforeEach, describe, expect, it, vi } from "vitest";

/** API de días festivos: lista con lo ya cerrado, y cerrar / reabrir solo por propietario o administrador. */

const session = { organizationId: "org_1", userId: "u_1", role: "owner" as string };
const closeDays = vi.fn(async (_org: string, days: { date: string; name: string }[]) =>
  days.map((d) => ({ date: d.date, status: "cerrado" as const, citas: 0 }))
);
const reopenDay = vi.fn(async (_org: string, _day: string) => true);
const businessClosures = vi.fn(async () => new Map([["2026-12-25", { id: "bk_1", notes: "Navidad" }]]));

vi.mock("@/lib/api", () => ({
  apiError: (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status }),
  parseBody: async (req: Request, schema: { safeParse: (v: unknown) => { success: boolean; data?: unknown } }) => {
    const r = schema.safeParse(await req.json());
    return r.success ? { ok: true, data: r.data } : { ok: false, response: Response.json({ error: "invalid" }, { status: 400 }) };
  },
  withCapability: (_cap: string, handler: (s: unknown, req: Request) => Promise<Response>) => (req?: Request) => handler(session, req as Request),
}));
vi.mock("@/server/agenda/flag", () => ({ agendaEnabled: () => true, agendaDisabledResponse: () => new Response("off", { status: 404 }) }));
vi.mock("@/server/agenda/settings", () => ({ getSettings: async () => ({ timezone: "America/Tijuana" }) }));
vi.mock("@/server/agenda/http", () => ({ bookingErrorResponse: () => new Response("err", { status: 409 }) }));
vi.mock("@/server/agenda/closures", () => ({
  businessClosures: () => businessClosures(),
  closeDays: (o: string, d: { date: string; name: string }[]) => closeDays(o, d),
  reopenDay: (o: string, d: string) => reopenDay(o, d),
}));
vi.mock("@/lib/time/slots", async (orig) => ({ ...(await orig<typeof import("@/lib/time/slots")>()), todayInTz: () => "2026-10-30" }));

import { GET, POST } from "@/app/api/calendar/holidays/route";

const post = (body: unknown) => POST(new Request("http://x/api/calendar/holidays", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  closeDays.mockClear();
  reopenDay.mockClear();
  session.role = "owner";
});

describe("GET /api/calendar/holidays", () => {
  it("trae los festivos próximos y marca los que ya están cerrados", async () => {
    const res = await GET();
    const { holidays } = (await res.json()) as { holidays: { date: string; name: string; official: boolean; closed: boolean }[] };
    const nav = holidays.find((h) => h.date === "2026-12-25")!;
    expect(nav).toMatchObject({ name: "Navidad", official: true, closed: true });
    expect(holidays.find((h) => h.date === "2026-12-24")?.closed).toBe(false);
    expect(holidays[0]!.date >= "2026-10-30").toBe(true);
    expect([...holidays].map((h) => h.date)).toEqual([...holidays.map((h) => h.date)].sort());
  });
});

describe("POST /api/calendar/holidays", () => {
  it("el propietario cierra y reabre", async () => {
    const res = await post({ close: [{ date: "2026-12-25", name: "Navidad" }], reopen: ["2026-12-31"] });
    expect(res.status).toBe(200);
    expect(closeDays).toHaveBeenCalledWith("org_1", [{ date: "2026-12-25", name: "Navidad" }]);
    expect(reopenDay).toHaveBeenCalledWith("org_1", "2026-12-31");
    const data = (await res.json()) as { closed: { status: string }[]; reopened: string[] };
    expect(data.closed[0]!.status).toBe("cerrado");
    expect(data.reopened).toEqual(["2026-12-31"]);
  });

  it("quien no es propietario ni administrador no puede cerrar días del negocio", async () => {
    session.role = "member";
    const res = await post({ close: [{ date: "2026-12-25", name: "Navidad" }] });
    expect(res.status).toBe(403);
    expect(closeDays).not.toHaveBeenCalled();
  });

  it("rechaza fechas mal escritas y nombres vacíos", async () => {
    expect((await post({ close: [{ date: "25/12/2026", name: "Navidad" }] })).status).toBe(400);
    expect((await post({ close: [{ date: "2026-12-25", name: "  " }] })).status).toBe(400);
    expect(closeDays).not.toHaveBeenCalled();
  });
});
