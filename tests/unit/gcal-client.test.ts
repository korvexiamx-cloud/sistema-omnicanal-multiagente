import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Call = { url: string; method: string; body: string | null };

describe("cliente de Google Calendar", () => {
  const calls: Call[] = [];
  let events: Record<string, unknown>[] = [];

  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("APP_BASE_URL", "http://localhost:3000");
    vi.stubEnv("DATABASE_URL", "postgresql://t:t@localhost:5432/t");
    vi.stubEnv("BETTER_AUTH_SECRET", "secret-de-test-suficiente");
    vi.stubEnv("ENCRYPTION_KEY", Buffer.alloc(32, 3).toString("base64"));
    vi.stubEnv("META_WEBHOOK_VERIFY_TOKEN", "verify-test");
    vi.stubEnv("OPENROUTER_API_TOKEN", "token-test");
    vi.stubEnv("OPENROUTER_MODEL", "modelo-test");
    vi.stubEnv("GOOGLE_OAUTH_CLIENT_ID", "cid");
    vi.stubEnv("GOOGLE_OAUTH_CLIENT_SECRET", "csecret");
    vi.stubEnv("GOOGLE_CAL_BASE_URL", "https://cal.test/v3");
    vi.stubEnv("GOOGLE_OAUTH_BASE_URL", "https://oauth.test");
    calls.length = 0;
    events = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, method: init?.method ?? "GET", body: typeof init?.body === "string" ? init.body : null });
        if (url.startsWith("https://oauth.test/token")) {
          return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600, refresh_token: "rt" }), { status: 200 });
        }
        if (url.includes("/events") && (init?.method ?? "GET") === "GET") {
          const page2 = url.includes("pageToken=p2");
          return new Response(
            JSON.stringify({ items: page2 ? [events[1]] : [events[0]], nextPageToken: page2 ? undefined : "p2" }),
            { status: 200 }
          );
        }
        if (init?.method === "POST") return new Response(JSON.stringify({ id: "ev_new" }), { status: 200 });
        if (init?.method === "DELETE") return new Response(null, { status: 410 });
        return new Response("{}", { status: 200 });
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("lista todas las páginas de eventos", async () => {
    const { listEvents, clearTokenCache } = await import("@/server/agenda/gcal/client");
    clearTokenCache();
    events = [{ id: "a" }, { id: "b" }];
    const out = await listEvents(
      { id: "l1", refreshToken: "rt", calendarId: "primary" },
      { fromIso: "2026-10-01T00:00:00Z", toIso: "2026-12-01T00:00:00Z" }
    );
    expect(out.map((e) => e.id)).toEqual(["a", "b"]);
    const listCalls = calls.filter((c) => c.url.includes("/events"));
    expect(listCalls[0]?.url).toContain("singleEvents=true");
  });

  it("si tras 8 páginas aún hay más, falla cerrado en vez de devolver una lectura truncada", async () => {
    const { listEvents, clearTokenCache, GcalError } = await import("@/server/agenda/gcal/client");
    clearTokenCache();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.startsWith("https://oauth.test/token")) {
          return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
        }
        return new Response(JSON.stringify({ items: [{ id: "x" }], nextPageToken: "siempre-hay-mas" }), { status: 200 });
      })
    );
    await expect(
      listEvents({ id: "l9", refreshToken: "rt9", calendarId: "primary" }, { fromIso: "2026-10-01T00:00:00Z", toIso: "2026-12-01T00:00:00Z" })
    ).rejects.toBeInstanceOf(GcalError);
  });

  it("crea el evento marcado con crmBooking y sin titulares ajenos", async () => {
    const { insertEvent, clearTokenCache } = await import("@/server/agenda/gcal/client");
    clearTokenCache();
    const id = await insertEvent(
      { id: "l1", refreshToken: "rt", calendarId: "primary" },
      { summary: "Cita — Ana", startUtc: "2026-10-09T16:00:00.000Z", durationMinutes: 30, timezone: "America/Tijuana", bookingId: "bk_1" }
    );
    expect(id).toBe("ev_new");
    const post = calls.find((c) => c.method === "POST" && c.url.includes("/events"));
    const body = JSON.parse(post!.body!) as { end: { dateTime: string }; extendedProperties: { private: { crmBooking: string } } };
    expect(body.extendedProperties.private.crmBooking).toBe("bk_1");
    expect(body.end.dateTime).toBe("2026-10-09T16:30:00.000Z");
  });

  it("borrar un evento que ya no existe (410) no falla", async () => {
    const { deleteEvent, clearTokenCache } = await import("@/server/agenda/gcal/client");
    clearTokenCache();
    await expect(deleteEvent({ id: "l1", refreshToken: "rt", calendarId: "primary" }, "gone")).resolves.toBeUndefined();
  });

  it("un permiso revocado (invalid_grant) pide reconectar", async () => {
    const { listEvents, clearTokenCache, GcalError } = await import("@/server/agenda/gcal/client");
    clearTokenCache();
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"error":"invalid_grant"}', { status: 400 })));
    await expect(
      listEvents({ id: "l2", refreshToken: "revocado", calendarId: "primary" }, { fromIso: "x", toIso: "y" })
    ).rejects.toSatisfy((e: unknown) => e instanceof GcalError && e.authBroken);
  });
});
