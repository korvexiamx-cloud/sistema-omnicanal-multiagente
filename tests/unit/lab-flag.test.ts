import { afterEach, describe, expect, it } from "vitest";
import { labGloballyEnabled, parseLabFlag } from "@/server/lab/flag";

/** El caso que importa es el DEFAULT: sin `LAB`, el Laboratorio no existe para nadie. */
describe("bandera LAB (Laboratorio)", () => {
  const original = process.env.LAB;
  afterEach(() => {
    if (original === undefined) delete process.env.LAB;
    else process.env.LAB = original;
  });

  it("sin variable está apagado", () => {
    expect(parseLabFlag(undefined)).toBe(false);
    expect(parseLabFlag("")).toBe(false);
    expect(parseLabFlag("   ")).toBe(false);
    delete process.env.LAB;
    expect(labGloballyEnabled()).toBe(false);
  });

  it("`on` y sus equivalentes lo encienden", () => {
    for (const v of ["on", "ON", " On ", "1", "true", "si", "sí", "yes"]) expect(parseLabFlag(v)).toBe(true);
    process.env.LAB = "on";
    expect(labGloballyEnabled()).toBe(true);
  });

  it("cualquier otra cosa lo deja apagado", () => {
    for (const v of ["off", "0", "false", "no", "talvez"]) expect(parseLabFlag(v)).toBe(false);
  });
});
