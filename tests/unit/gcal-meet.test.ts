import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Call = { url: string; method: string; body: Record<string, unknown> | null };

const LINK = { id: "l1", refreshToken: "rt", calendarId: "primary" };
const EVENT = {
  summary: "Cita — Ana",
  startUtc: "2026-10-20T15:00:00.000Z",
  durationMinutes: 30,
  timezone: "America/Tijuana",
  bookingId: "bk_1",
};

describe("Google Meet por cita", () => {
  const calls: Call[] = [];
  /** Lo que Google responde a cada método; cada prueba lo ajusta. */
  let reply: { post: unknown; get: unknown; patch: unknown };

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
    reply = { post: { id: "ev1" }, get: { id: "ev1" }, patch: { id: "ev1" } };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith("https://oauth.test/token")) {
          return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
        }
        const method = init?.method ?? "GET";
        calls.push({ url, method, body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
        const body = method === "POST" ? reply.post : method === "PATCH" ? reply.patch : reply.get;
        return new Response(JSON.stringify(body), { status: 200 });
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("al crear con Meet pide la conferencia (con requestId de la cita) y devuelve el enlace", async () => {
    reply.post = { id: "ev1", hangoutLink: "https://meet.google.com/abc-defg-hij" };
    const { insertEventWithMeet, clearTokenCache } = await import("@/server/agenda/gcal/client");
    clearTokenCache();
    const out = await insertEventWithMeet(LINK, EVENT, true);
    expect(out).toEqual({ id: "ev1", meetUrl: "https://meet.google.com/abc-defg-hij" });
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toContain("conferenceDataVersion=1");
    expect(post.body?.conferenceData).toEqual({
      createRequest: { requestId: "bk_1", conferenceSolutionKey: { type: "hangoutsMeet" } },
    });
  });

  it("sin Meet el evento sale igual que siempre: sin conferencia y sin el parámetro", async () => {
    const { insertEvent, clearTokenCache } = await import("@/server/agenda/gcal/client");
    clearTokenCache();
    expect(await insertEvent(LINK, EVENT)).toBe("ev1");
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).not.toContain("conferenceDataVersion");
    expect(post.body).not.toHaveProperty("conferenceData");
  });

  it("si Google responde la conferencia `pending`, no hay enlace todavía (se relee después)", async () => {
    reply.post = { id: "ev1", conferenceData: { createRequest: { status: { statusCode: "pending" } } } };
    const { insertEventWithMeet, clearTokenCache } = await import("@/server/agenda/gcal/client");
    clearTokenCache();
    expect(await insertEventWithMeet(LINK, EVENT, true)).toEqual({ id: "ev1", meetUrl: null });
  });

  it("meetUrlOf lee el enlace de hangoutLink o del punto de entrada de video", async () => {
    const { meetUrlOf } = await import("@/server/agenda/gcal/client");
    expect(meetUrlOf({ hangoutLink: "https://meet.google.com/a" })).toBe("https://meet.google.com/a");
    expect(
      meetUrlOf({
        conferenceData: {
          entryPoints: [
            { entryPointType: "phone", uri: "tel:+1" },
            { entryPointType: "video", uri: "https://meet.google.com/b" },
          ],
        },
      })
    ).toBe("https://meet.google.com/b");
    expect(meetUrlOf(null)).toBeNull();
    expect(meetUrlOf({})).toBeNull();
  });

  it("agregar Meet a un evento que ya tiene conferencia devuelve esa, sin crear otra", async () => {
    reply.get = { id: "ev1", hangoutLink: "https://meet.google.com/ya-existe" };
    const { addMeetToEvent, clearTokenCache } = await import("@/server/agenda/gcal/client");
    clearTokenCache();
    expect(await addMeetToEvent(LINK, "ev1", "bk_1")).toBe("https://meet.google.com/ya-existe");
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
  });

  it("agregar Meet a un evento sin conferencia la pide con PATCH y el requestId de la cita", async () => {
    reply.patch = { id: "ev1", hangoutLink: "https://meet.google.com/nuevo" };
    const { addMeetToEvent, clearTokenCache } = await import("@/server/agenda/gcal/client");
    clearTokenCache();
    expect(await addMeetToEvent(LINK, "ev1", "bk_1")).toBe("https://meet.google.com/nuevo");
    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch.url).toContain("conferenceDataVersion=1");
    expect(patch.body?.conferenceData).toEqual({
      createRequest: { requestId: "bk_1", conferenceSolutionKey: { type: "hangoutsMeet" } },
    });
  });
});

describe("conector google-meet", () => {
  it("está en el catálogo como externo, con enlace por cita y reprogramable", async () => {
    const { CONNECTOR_META, CONNECTOR_ORDER, isConnectorId } = await import("@/lib/agenda-connectors");
    expect(isConnectorId("google-meet")).toBe(true);
    expect(CONNECTOR_ORDER[0]).toBe("enlace-fijo"); // el soberano sigue primero y es el default
    expect(CONNECTOR_META["google-meet"]).toMatchObject({ external: true, perBookingLink: true, updatesMeeting: true });
  });

  it("no inventa enlace: lo trae el espejo de Calendar, así que la cita nace con enlace pendiente", async () => {
    const { googleMeetConnector } = await import("@/server/agenda/connectors/google-meet");
    expect(googleMeetConnector.requiresCredentials).toBe(false);
    const out = await googleMeetConnector.createMeeting(
      {},
      { topic: "Cita", startUtc: "2026-10-20T15:00:00.000Z", durationMinutes: 30, timezone: "America/Tijuana" }
    );
    expect(out).toEqual({ externalId: null, joinUrl: null });
  });
});
