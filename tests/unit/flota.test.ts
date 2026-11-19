import { describe, expect, it } from "vitest";
import * as fleet from "../../scripts/fleet/lib.mjs";
import { resolvePlatform } from "@/lib/platform-mode";

describe("flota · identificadores", () => {
  it("slugify quita acentos y símbolos", () => {
    expect(fleet.slugify("Clínica Sol & Luna")).toBe("clinica-sol-luna");
    expect(fleet.slugify("  ¡¡  ")).toBe("");
  });

  it("normalizeDomain acepta dominios y rechaza basura", () => {
    expect(fleet.normalizeDomain("https://CRM.Cliente.com/ruta")).toBe("crm.cliente.com");
    expect(fleet.normalizeDomain("localhost")).toBeNull();
    expect(fleet.normalizeDomain("no es dominio")).toBeNull();
  });
});

describe("flota · variables de una instancia", () => {
  const secrets = fleet.generateSecrets();

  it("cada alta trae secretos propios y del tamaño correcto", () => {
    const otros = fleet.generateSecrets();
    expect(otros.ENCRYPTION_KEY).not.toBe(secrets.ENCRYPTION_KEY);
    expect(Buffer.from(secrets.ENCRYPTION_KEY, "base64")).toHaveLength(32);
    expect(secrets.BETTER_AUTH_SECRET.length).toBeGreaterThanOrEqual(32);
  });

  it("el env de una instancia dedicada apaga la plataforma (fase 4) y fija el giro (fase 3)", () => {
    const env = fleet.buildInstanceEnv({ domain: "crm.cliente.com", vertical: "dentista", secrets, dbHost: "db-x" });
    expect(env.APP_BASE_URL).toBe("https://crm.cliente.com");
    expect(env.DATABASE_URL).toContain("@db-x:5432");
    expect(env.VERTICALS_ENABLED).toBe("dentista");
    expect(resolvePlatform(env)).toEqual({ signup: false, billing: false, support: false, adminApi: false });
  });

  it("--admin-remoto deja solo la API de administración encendida", () => {
    const env = fleet.buildInstanceEnv({ domain: "crm.cliente.com", vertical: "dentista", secrets, dbHost: "db-x", platformAdminApi: true });
    expect(resolvePlatform(env)).toEqual({ signup: false, billing: false, support: false, adminApi: true });
  });

  it("renderEnv entrecomilla lo que lo necesita", () => {
    expect(fleet.renderEnv({ A: "x", B: "con espacio" })).toBe('A=x\nB="con espacio"\n');
  });
});

describe("flota · registro y salud", () => {
  const ok = { slug: "a", nombre: "A", dominio: "a.example.com" };

  it("valida duplicados y campos inválidos", () => {
    expect(fleet.validateRegistry({ clientes: [ok, { ...ok, slug: "b", dominio: "b.example.com", nombre: "B" }] })).toEqual([]);
    expect(fleet.validateRegistry({ clientes: [ok, { ...ok, nombre: "otro" }] })).toHaveLength(2);
    expect(fleet.validateRegistry({ clientes: [{ slug: "Mal Slug", dominio: "x", nombre: "" }] })).toHaveLength(3);
    expect(fleet.validateRegistry({})).toHaveLength(1);
  });

  it("interpreta /api/health", () => {
    expect(fleet.interpretHealth({ status: 200, body: { ok: true, version: "3.1.0", commit: "abc", dbTimezoneOk: true } })).toEqual({ ok: true, version: "3.1.0", commit: "abc" });
    expect(fleet.interpretHealth({ status: 503, body: { ok: false } }).ok).toBe(false);
    expect(fleet.interpretHealth({ status: 200, body: { ok: true, dbTimezoneOk: false } }).ok).toBe(false);
    expect(fleet.interpretHealth({ error: "timeout" }).ok).toBe(false);
  });

  it("resume la flota: caídas y desactualizadas", () => {
    const r = [
      { cliente: ok, health: { ok: true, version: "3.1.0" } },
      { cliente: ok, health: { ok: true, version: "3.0.0" } },
      { cliente: ok, health: { ok: false, reason: "HTTP 502" } },
    ];
    const s = fleet.summarizeFleet(r, "3.1.0");
    expect(s.caidos).toHaveLength(1);
    expect(s.atrasados).toHaveLength(1);
    expect(s.ok).toBe(false);
    expect(fleet.summarizeFleet(r.slice(0, 1), "3.1.0").ok).toBe(true);
  });
});
