import { describe, expect, it } from "vitest";
import { resolvePlatform } from "@/lib/platform-mode";

describe("PLATFORM_MODE", () => {
  it("sin variables todo queda encendido (comportamiento de siempre)", () => {
    expect(resolvePlatform({})).toEqual({ signup: true, billing: true, support: true, adminApi: true });
  });

  it("PLATFORM_MODE=off apaga toda la capa de plataforma", () => {
    expect(resolvePlatform({ PLATFORM_MODE: "off" })).toEqual({ signup: false, billing: false, support: false, adminApi: false });
  });

  it("un interruptor suelto sobreescribe al preset, en cualquier sentido", () => {
    expect(resolvePlatform({ PLATFORM_MODE: "off", PLATFORM_ADMIN_API: "on" })).toEqual({
      signup: false,
      billing: false,
      support: false,
      adminApi: true,
    });
    expect(resolvePlatform({ PLATFORM_BILLING: "off" })).toEqual({ signup: true, billing: false, support: true, adminApi: true });
  });

  it("acepta variantes y espacios; un valor desconocido no apaga nada", () => {
    expect(resolvePlatform({ PLATFORM_MODE: " OFF " }).signup).toBe(false);
    expect(resolvePlatform({ PLATFORM_MODE: "0" }).billing).toBe(false);
    expect(resolvePlatform({ PLATFORM_MODE: "quizás" }).signup).toBe(true);
    expect(resolvePlatform({ PLATFORM_MODE: "off", PLATFORM_SUPPORT: "talvez" }).support).toBe(false);
    expect(resolvePlatform({ PLATFORM_SIGNUP: "" }).signup).toBe(true);
  });
});

describe("PLATFORM_MODE en las rutas", () => {
  it("apagado: withSuperAdmin y withAuth(platform) responden 404 sin tocar sesión ni base", async () => {
    const { vi } = await import("vitest");
    vi.stubEnv("PLATFORM_MODE", "off");
    try {
      const { withAuth, withSuperAdmin } = await import("@/lib/api");
      let called = false;
      const admin = withSuperAdmin(async () => {
        called = true;
        return Response.json({});
      });
      const support = withAuth(
        async () => {
          called = true;
          return Response.json({});
        },
        { platform: "support" }
      );
      expect((await admin()).status).toBe(404);
      expect((await support()).status).toBe(404);
      expect(called).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
