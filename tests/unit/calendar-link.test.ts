import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("enlace firmado «Agregar a mi calendario»", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("APP_BASE_URL", "https://crm.ejemplo.com/");
    vi.stubEnv("DATABASE_URL", "postgresql://t:t@localhost:5432/t");
    vi.stubEnv("BETTER_AUTH_SECRET", "secret-de-test-suficiente");
    vi.stubEnv("ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"));
    vi.stubEnv("META_WEBHOOK_VERIFY_TOKEN", "verify-test");
    vi.stubEnv("OPENROUTER_API_TOKEN", "token-test");
    vi.stubEnv("OPENROUTER_MODEL", "modelo-test");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("la URL pública lleva el id firmado y termina en .ics", async () => {
    const { calendarUrlFor } = await import("@/lib/calendar-link");
    const url = calendarUrlFor("bk_abc123");
    expect(url).toMatch(/^https:\/\/crm\.ejemplo\.com\/api\/public\/calendar\/bk_abc123\.[0-9a-f]{32}\.ics$/);
  });

  it("verifica el token (con o sin .ics) y devuelve el id de la cita", async () => {
    const { signCalendarToken, verifyCalendarToken } = await import("@/lib/calendar-link");
    const token = signCalendarToken("bk_abc123");
    expect(verifyCalendarToken(token)).toBe("bk_abc123");
    expect(verifyCalendarToken(`${token}.ics`)).toBe("bk_abc123");
  });

  it("rechaza una firma alterada o la firma de OTRA cita (no se puede pedir la cita de otro)", async () => {
    const { signCalendarToken, verifyCalendarToken } = await import("@/lib/calendar-link");
    const token = signCalendarToken("bk_abc123");
    const sig = token.split(".")[1]!;
    expect(verifyCalendarToken(`bk_otra999.${sig}`)).toBeNull();
    expect(verifyCalendarToken(`bk_abc123.${sig.replace(/.$/, sig.endsWith("0") ? "1" : "0")}`)).toBeNull();
    expect(verifyCalendarToken("bk_abc123")).toBeNull();
    expect(verifyCalendarToken("")).toBeNull();
    expect(verifyCalendarToken("../../etc.passwd.00000000000000000000000000000000")).toBeNull();
  });
});
