import { describe, expect, it } from "vitest";
import { parsePublicacionesOrgs, publicacionesEnabledIn } from "@/server/publications/flag";

/**
 * Publicaciones: igual que las demás banderas, el caso que importa es el
 * DEFAULT (apagada). Y la novedad: `PUBLICACIONES_ORGS` la limita a ciertos
 * negocios para que el operador pruebe sin que los clientes la vean.
 */

describe("publicacionesEnabledIn", () => {
  it("sin variable, no existe para nadie", () => {
    expect(publicacionesEnabledIn({}, "org_1")).toBe(false);
    expect(publicacionesEnabledIn({ PUBLICACIONES: "off" }, "org_1")).toBe(false);
    expect(publicacionesEnabledIn({ PUBLICACIONES: "", PUBLICACIONES_ORGS: "org_1" }, "org_1")).toBe(false);
  });

  it("encendida sin lista: todos los negocios de la instancia", () => {
    expect(publicacionesEnabledIn({ PUBLICACIONES: "on" }, "org_1")).toBe(true);
    expect(publicacionesEnabledIn({ PUBLICACIONES: " ON " }, "org_2")).toBe(true);
    expect(publicacionesEnabledIn({ PUBLICACIONES: "on", PUBLICACIONES_ORGS: "  " }, "org_2")).toBe(true);
  });

  it("encendida con lista: solo los negocios de la lista", () => {
    const env = { PUBLICACIONES: "on", PUBLICACIONES_ORGS: "org_operador, org_demo" };
    expect(publicacionesEnabledIn(env, "org_operador")).toBe(true);
    expect(publicacionesEnabledIn(env, "org_demo")).toBe(true);
    expect(publicacionesEnabledIn(env, "org_cliente")).toBe(false);
  });

  it("sin sesión (sin organización) cuenta como apagada aunque haya lista", () => {
    const env = { PUBLICACIONES: "on", PUBLICACIONES_ORGS: "org_operador" };
    expect(publicacionesEnabledIn(env, null)).toBe(false);
    expect(publicacionesEnabledIn(env, undefined)).toBe(false);
    // Sin lista, sin sesión sigue siendo «encendida para la instancia» (la pestaña se decide con sesión de todos modos).
    expect(publicacionesEnabledIn({ PUBLICACIONES: "on" }, null)).toBe(true);
  });
});

describe("parsePublicacionesOrgs", () => {
  it("admite coma, punto y coma, espacios y saltos de línea", () => {
    expect([...parsePublicacionesOrgs("a,b; c\nd  ,, e")]).toEqual(["a", "b", "c", "d", "e"]);
    expect(parsePublicacionesOrgs(undefined).size).toBe(0);
  });
});
