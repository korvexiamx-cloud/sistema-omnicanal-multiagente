import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emailFromFicha, extractEmail } from "@/lib/client-email";
import { buildBookingIcs, DEFAULT_CALENDAR_ALARMS, normalizeCalendarAlarms } from "@/lib/ics";

describe("correo del cliente para la invitación", () => {
  it("extrae el primer correo válido de un mensaje, en minúsculas", () => {
    expect(extractEmail("Mi correo es Ana.Lopez+citas@Gmail.com, gracias")).toBe("ana.lopez+citas@gmail.com");
    expect(extractEmail("escríbeme a juan@empresa.com.mx")).toBe("juan@empresa.com.mx");
  });

  it("no inventa correos de texto que no lo es", () => {
    expect(extractEmail("hola buenas tardes")).toBeNull();
    expect(extractEmail("mi arroba @ no tiene dominio")).toBeNull();
    expect(extractEmail("a@b")).toBeNull();
    expect(extractEmail(null)).toBeNull();
  });

  it("lo reconoce en la ficha bajo las claves habituales (correo, email, mail…)", () => {
    expect(emailFromFicha({ correo: "ana@x.com" })).toBe("ana@x.com");
    expect(emailFromFicha({ Email: "Ana@X.com" })).toBe("ana@x.com");
    expect(emailFromFicha({ correo_electronico: "ana@x.com" })).toBe("ana@x.com");
    expect(emailFromFicha({ ciudad: "Mexicali", telefono: "686" })).toBeNull();
    expect(emailFromFicha({ correo: "no es un correo" })).toBeNull();
    expect(emailFromFicha(null)).toBeNull();
  });
});

describe("alarmas editables del calendario del cliente", () => {
  it("sin configurar valen las de siempre (1 día y 30 min antes)", () => {
    expect(normalizeCalendarAlarms(null)).toEqual(DEFAULT_CALENDAR_ALARMS);
    expect(normalizeCalendarAlarms(undefined)).toEqual([1440, 30]);
  });

  it("acepta hasta 3, sin repetir, de la más lejana a la más cercana, en minutos enteros", () => {
    expect(normalizeCalendarAlarms([30, 1440, 60, 15, 60])).toEqual([1440, 60, 30]);
    expect(normalizeCalendarAlarms([90.4])).toEqual([90]);
  });

  it("descarta lo inválido (cero, negativos, texto, más de 4 semanas); una lista vacía = sin alarmas", () => {
    expect(normalizeCalendarAlarms([0, -5, "x", 99999999, 45])).toEqual([45]);
    expect(normalizeCalendarAlarms([])).toEqual([]);
  });

  const base = {
    bookingId: "bk_1",
    uidDomain: "crm.ejemplo.com",
    startUtc: new Date("2026-10-21T15:30:00.000Z"),
    durationMinutes: 45,
    summary: "Cita",
    cancelled: false,
    updatedAt: new Date("2026-10-20T18:00:00.000Z"),
    now: new Date("2026-10-20T18:05:00.000Z"),
  };

  it("el archivo lleva exactamente las alarmas del negocio", () => {
    const ics = buildBookingIcs({ ...base, alarmsMinutesBefore: [2880, 120, 10] });
    expect(ics).toContain("TRIGGER:-PT2880M");
    expect(ics).toContain("TRIGGER:-PT120M");
    expect(ics).toContain("TRIGGER:-PT10M");
    expect((ics.match(/BEGIN:VALARM/g) ?? []).length).toBe(3);
  });

  it("sin alarmas el evento se agrega sin avisos", () => {
    expect(buildBookingIcs({ ...base, alarmsMinutesBefore: [] })).not.toContain("VALARM");
  });
});

describe("Google Calendar: la invitación al cliente", () => {
  type Call = { url: string; method: string; body: Record<string, unknown> | null };
  const calls: Call[] = [];
  const LINK = { id: "l1", refreshToken: "rt", calendarId: "primary" };
  const EVENT = {
    summary: "Cita — Ana",
    startUtc: "2026-10-21T18:00:00.000Z",
    durationMinutes: 45,
    timezone: "America/Tijuana",
    bookingId: "bk_1",
  };
  let eventOnGoogle: Record<string, unknown> = { id: "ev1" };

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
    eventOnGoogle = { id: "ev1" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith("https://oauth.test/token")) {
          return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
        }
        const method = init?.method ?? "GET";
        calls.push({ url, method, body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
        if (method === "DELETE") return new Response(null, { status: 204 });
        return new Response(JSON.stringify(method === "GET" ? eventOnGoogle : { id: "ev1" }), { status: 200 });
      })
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("al crear con correo, el cliente queda como invitado y Google le manda la invitación", async () => {
    const { insertEventWithMeet, clearTokenCache } = await import("@/server/agenda/gcal/client");
    clearTokenCache();
    await insertEventWithMeet(LINK, EVENT, false, "ana@x.com");
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toContain("sendUpdates=all");
    expect(post.body?.attendees).toEqual([{ email: "ana@x.com" }]);
  });

  it("sin correo no hay invitados ni avisos (el espejo de siempre)", async () => {
    const { insertEventWithMeet, clearTokenCache } = await import("@/server/agenda/gcal/client");
    clearTokenCache();
    await insertEventWithMeet(LINK, EVENT, false, null);
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).not.toContain("sendUpdates");
    expect(post.body).not.toHaveProperty("attendees");
  });

  it("Meet e invitación juntos piden ambas cosas en la misma consulta", async () => {
    const { insertEventWithMeet, clearTokenCache, eventQuery } = await import("@/server/agenda/gcal/client");
    clearTokenCache();
    await insertEventWithMeet(LINK, EVENT, true, "ana@x.com");
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toContain("conferenceDataVersion=1");
    expect(post.url).toContain("sendUpdates=all");
    expect(eventQuery({})).toBe("");
  });

  it("mover o cancelar avisan al cliente solo cuando se pide (notify)", async () => {
    const { patchEvent, deleteEvent, clearTokenCache } = await import("@/server/agenda/gcal/client");
    clearTokenCache();
    await patchEvent(LINK, "ev1", EVENT, true);
    await deleteEvent(LINK, "ev1", true);
    await patchEvent(LINK, "ev1", EVENT);
    await deleteEvent(LINK, "ev1");
    const urls = calls.map((c) => `${c.method} ${c.url.includes("sendUpdates=all") ? "avisa" : "calla"}`);
    expect(urls).toEqual(["PATCH avisa", "DELETE avisa", "PATCH calla", "DELETE calla"]);
  });

  it("agregar al cliente a un evento que ya existe conserva a los invitados y no repite", async () => {
    const { addAttendee, clearTokenCache } = await import("@/server/agenda/gcal/client");
    clearTokenCache();
    eventOnGoogle = { id: "ev1", attendees: [{ email: "otro@x.com" }] };
    expect(await addAttendee(LINK, "ev1", "ana@x.com")).toBe(true);
    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch.url).toContain("sendUpdates=all");
    expect(patch.body?.attendees).toEqual([{ email: "otro@x.com" }, { email: "ana@x.com" }]);

    calls.length = 0;
    eventOnGoogle = { id: "ev1", attendees: [{ email: "ANA@x.com" }] };
    expect(await addAttendee(LINK, "ev1", "ana@x.com")).toBe(true);
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
  });
});

describe("plantillas: la línea de la invitación de Google", () => {
  it("sale solo cuando hay texto de invitación y la confirmación/reagendado por defecto la traen", async () => {
    const { renderConfirmation, DEFAULT_CONFIRMATION_TEMPLATE, DEFAULT_RESCHEDULE_TEMPLATE, DEFAULT_CANCEL_TEMPLATE } = await import(
      "@/lib/booking-confirmation"
    );
    expect(DEFAULT_CONFIRMATION_TEMPLATE).toContain("{invitacion}");
    expect(DEFAULT_RESCHEDULE_TEMPLATE).toContain("{invitacion}");
    expect(DEFAULT_CANCEL_TEMPLATE).not.toContain("{invitacion}");
    const con = renderConfirmation(DEFAULT_CONFIRMATION_TEMPLATE, { nombre: "Ana", invitacion: "📧 Mándame tu correo" });
    expect(con).toContain("📧 Mándame tu correo");
    expect(renderConfirmation(DEFAULT_CONFIRMATION_TEMPLATE, { nombre: "Ana" })).not.toContain("correo");
  });

  it("el asistente la agrega a confirmación y reagendado, y no a la cancelación", async () => {
    const { buildConfirmationTemplate, defaultWizardState } = await import("@/lib/booking-confirmation");
    expect(buildConfirmationTemplate(defaultWizardState("confirmation"), "confirmation")).toContain("{invitacion}");
    expect(buildConfirmationTemplate(defaultWizardState("reschedule"), "reschedule")).toContain("{invitacion}");
    expect(buildConfirmationTemplate(defaultWizardState("cancel"), "cancel")).not.toContain("{invitacion}");
  });
});
