import { describe, expect, it } from "vitest";
import { cleanText, generateLinkKey, isLinkKey, phoneDigits, publicBookSchema } from "@/lib/public-booking";
import { withinDays } from "@/server/agenda/public-booking";

/**
 * Reserva pública en línea — lo que protege el enlace sin sesión: la llave no adivinable, lo que se acepta del
 * formulario y la ventana de días que se ofrece.
 */
describe("llave del enlace", () => {
  it("genera llaves largas, distintas y con forma válida", () => {
    const a = generateLinkKey();
    const b = generateLinkKey();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(32);
    expect(isLinkKey(a)).toBe(true);
  });

  it("rechaza lo que no tiene forma de llave antes de tocar la BD", () => {
    for (const bad of ["", "corta", "x".repeat(65), "con espacios en medio 123456", "../etc/passwd-aaaaaaaaaa", null, undefined, 42]) {
      expect(isLinkKey(bad)).toBe(false);
    }
  });
});

describe("datos del formulario", () => {
  it("limpia espacios y caracteres de control", () => {
    expect(cleanText("  Ana \n\t  María\u0000 ", 80)).toBe("Ana María");
    expect(cleanText("x".repeat(500), 10)).toHaveLength(10);
  });

  it("acepta teléfonos de 7 a 15 dígitos y descarta el resto", () => {
    expect(phoneDigits("+1 (809) 555-1234")).toBe("18095551234");
    expect(phoneDigits("52 662 123 4567")).toBe("526621234567");
    expect(phoneDigits("12345")).toBeNull();
    expect(phoneDigits("1".repeat(16))).toBeNull();
    expect(phoneDigits("abc")).toBeNull();
  });

  it("exige un instante con zona horaria y no acepta campos de más tamaño", () => {
    const ok = { name: "Ana", phone: "18095551234", startUtc: "2030-01-15T15:00:00.000Z" };
    expect(publicBookSchema.safeParse(ok).success).toBe(true);
    expect(publicBookSchema.safeParse({ ...ok, startUtc: "2030-01-15 15:00" }).success).toBe(false);
    expect(publicBookSchema.safeParse({ ...ok, name: "x".repeat(201) }).success).toBe(false);
    expect(publicBookSchema.safeParse({ ...ok, startUtc: undefined }).success).toBe(false);
  });
});

describe("ventana de días", () => {
  const tz = "America/Santo_Domingo";
  const now = new Date("2030-01-15T14:00:00Z"); // 10:00 en Santo Domingo (UTC-4)

  it("incluye hoy y excluye ayer y el día fuera de la ventana", () => {
    expect(withinDays("2030-01-15", 14, tz, now)).toBe(true);
    expect(withinDays("2030-01-28", 14, tz, now)).toBe(true);
    expect(withinDays("2030-01-29", 14, tz, now)).toBe(false);
    expect(withinDays("2030-01-14", 14, tz, now)).toBe(false);
  });

  it("cuenta «hoy» en la zona del negocio, no en UTC", () => {
    // 02:00 UTC del 16 ya es noche del 15 en Santo Domingo: hoy sigue siendo el 15.
    const late = new Date("2030-01-16T02:00:00Z");
    expect(withinDays("2030-01-15", 14, tz, late)).toBe(true);
  });
});
