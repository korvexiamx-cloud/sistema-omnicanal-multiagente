import { describe, expect, it } from "vitest";
import { parseCatalogFlag } from "@/server/catalog/flag";

/**
 * 018 — Misma prueba que 015 (agenda) para la bandera del catálogo: el caso
 * que importa es el DEFAULT, apagado.
 */

describe("parseCatalogFlag", () => {
  it("sin variable, el catálogo no existe", () => {
    expect(parseCatalogFlag(undefined)).toBe(false);
    expect(parseCatalogFlag("")).toBe(false);
    expect(parseCatalogFlag("   ")).toBe(false);
  });

  it("`on` lo enciende, con espacios y mayúsculas de por medio", () => {
    expect(parseCatalogFlag("on")).toBe(true);
    expect(parseCatalogFlag("ON")).toBe(true);
    expect(parseCatalogFlag("  On  ")).toBe(true);
  });

  it("acepta las otras formas de decir que sí", () => {
    expect(parseCatalogFlag("1")).toBe(true);
    expect(parseCatalogFlag("true")).toBe(true);
    expect(parseCatalogFlag("si")).toBe(true);
    expect(parseCatalogFlag("sí")).toBe(true);
    expect(parseCatalogFlag("yes")).toBe(true);
  });

  it("cualquier otra cosa lo deja apagado", () => {
    expect(parseCatalogFlag("off")).toBe(false);
    expect(parseCatalogFlag("false")).toBe(false);
    expect(parseCatalogFlag("0")).toBe(false);
    expect(parseCatalogFlag("catalogo")).toBe(false);
  });
});
