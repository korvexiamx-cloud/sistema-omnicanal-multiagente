import { describe, expect, it } from "vitest";
import { parseNocodbFlag } from "@/server/kb/flag";

/**
 * 019 — Misma prueba que 018 (catálogo) para la bandera del conector NocoDB:
 * el caso que importa es el DEFAULT, apagado.
 */

describe("parseNocodbFlag", () => {
  it("sin variable, el conector NocoDB no existe", () => {
    expect(parseNocodbFlag(undefined)).toBe(false);
    expect(parseNocodbFlag("")).toBe(false);
    expect(parseNocodbFlag("   ")).toBe(false);
  });

  it("`on` lo enciende, con espacios y mayúsculas de por medio", () => {
    expect(parseNocodbFlag("on")).toBe(true);
    expect(parseNocodbFlag("ON")).toBe(true);
    expect(parseNocodbFlag("  On  ")).toBe(true);
  });

  it("acepta las otras formas de decir que sí", () => {
    expect(parseNocodbFlag("1")).toBe(true);
    expect(parseNocodbFlag("true")).toBe(true);
    expect(parseNocodbFlag("si")).toBe(true);
    expect(parseNocodbFlag("sí")).toBe(true);
    expect(parseNocodbFlag("yes")).toBe(true);
  });

  it("cualquier otra cosa lo deja apagado", () => {
    expect(parseNocodbFlag("off")).toBe(false);
    expect(parseNocodbFlag("false")).toBe(false);
    expect(parseNocodbFlag("0")).toBe(false);
    expect(parseNocodbFlag("nocodb")).toBe(false);
  });
});
