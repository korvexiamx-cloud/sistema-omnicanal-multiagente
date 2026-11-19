import { beforeEach, describe, expect, it, vi } from "vitest";

const execute = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ getDb: () => ({ execute }) }));

beforeEach(() => execute.mockReset());

describe("/api/health · zona horaria de la base", () => {
  it("reporta UTC como correcto", async () => {
    execute.mockResolvedValue([{ tz: "UTC" }]);
    const { GET } = await import("@/app/api/health/route");
    const body = await (await GET()).json();
    expect(body).toMatchObject({ ok: true, dbTimezone: "UTC", dbTimezoneOk: true });
  });

  it("avisa cuando la sesión NO está en UTC", async () => {
    execute.mockResolvedValue([{ tz: "America/Tijuana" }]);
    const { GET } = await import("@/app/api/health/route");
    const body = await (await GET()).json();
    expect(body).toMatchObject({ ok: true, dbTimezone: "America/Tijuana", dbTimezoneOk: false });
  });
});
