import { beforeEach, describe, expect, it } from "vitest";
import { AUTH_RATE_LIMIT, checkRateLimit, resetRateLimit } from "@/lib/rate-limit";

describe("rate limit por IP (FR-062: 10 / 10 min → 429)", () => {
  beforeEach(() => resetRateLimit());

  it("permite hasta el máximo y bloquea el siguiente", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < AUTH_RATE_LIMIT.max; i++) {
      expect(
        checkRateLimit("login:1.2.3.4", AUTH_RATE_LIMIT, t0 + i).allowed
      ).toBe(true);
    }
    expect(
      checkRateLimit("login:1.2.3.4", AUTH_RATE_LIMIT, t0 + 100).allowed
    ).toBe(false);
  });

  it("la ventana desliza: pasados 10 minutos vuelve a permitir", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < AUTH_RATE_LIMIT.max; i++) {
      checkRateLimit("k", AUTH_RATE_LIMIT, t0 + i);
    }
    expect(checkRateLimit("k", AUTH_RATE_LIMIT, t0 + 1000).allowed).toBe(false);
    expect(
      checkRateLimit("k", AUTH_RATE_LIMIT, t0 + AUTH_RATE_LIMIT.windowMs + 500)
        .allowed
    ).toBe(true);
  });

  it("claves distintas (IPs) no se afectan entre sí", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < AUTH_RATE_LIMIT.max; i++) {
      checkRateLimit("login:1.1.1.1", AUTH_RATE_LIMIT, t0 + i);
    }
    expect(
      checkRateLimit("login:1.1.1.1", AUTH_RATE_LIMIT, t0 + 100).allowed
    ).toBe(false);
    expect(
      checkRateLimit("login:2.2.2.2", AUTH_RATE_LIMIT, t0 + 100).allowed
    ).toBe(true);
  });
});

describe("poda de claves viejas", () => {
  it("el mapa no crece sin límite al rotar claves: las vencidas se barren", async () => {
    const { checkRateLimit } = await import("@/lib/rate-limit");
    const g = globalThis as unknown as { __crmRateLimit?: Map<string, number[]> };
    const t0 = 1_000_000_000;
    for (let i = 0; i < 6_000; i++) checkRateLimit(`rot:${i}`, { windowMs: 60_000, max: 5 }, t0);
    expect(g.__crmRateLimit!.size).toBeGreaterThan(5_000);
    // 26 horas después, otra llamada dispara el barrido de las que ya no cuentan.
    checkRateLimit("nueva", { windowMs: 60_000, max: 5 }, t0 + 26 * 3_600_000);
    expect(g.__crmRateLimit!.size).toBeLessThan(10);
  });
});
