import { afterEach, describe, expect, it, vi } from "vitest";
import { isSuperAdminEmail } from "@/lib/superadmin";

/** Multi-tenant: quién puede crear organizaciones-cliente (/admin/clientes). */

afterEach(() => vi.unstubAllEnvs());

describe("isSuperAdminEmail", () => {
  it("sin SUPERADMIN_EMAILS → nadie es súper-admin", () => {
    vi.stubEnv("SUPERADMIN_EMAILS", "");
    expect(isSuperAdminEmail("owner@negocio.com")).toBe(false);
  });

  it("correo en la lista → súper-admin", () => {
    vi.stubEnv("SUPERADMIN_EMAILS", "admin@example.com, otro@x.com");
    expect(isSuperAdminEmail("admin@example.com")).toBe(true);
  });

  it("comparación insensible a mayúsculas y espacios", () => {
    vi.stubEnv("SUPERADMIN_EMAILS", " Admin@Example.com ");
    expect(isSuperAdminEmail("admin@example.com")).toBe(true);
  });

  it("correo fuera de la lista → false", () => {
    vi.stubEnv("SUPERADMIN_EMAILS", "admin@example.com");
    expect(isSuperAdminEmail("cliente@negocio.com")).toBe(false);
  });

  it("email nulo/vacío → false aunque la lista exista", () => {
    vi.stubEnv("SUPERADMIN_EMAILS", "admin@example.com");
    expect(isSuperAdminEmail(null)).toBe(false);
    expect(isSuperAdminEmail("")).toBe(false);
  });
});
