import { describe, expect, it } from "vitest";
import { samePhone, sameTelegramId } from "@/server/staff/identify";

/** 020 — Modo staff: comparación tolerante de teléfono y Telegram ID. */

describe("sameTelegramId", () => {
  it("compara ids numéricos exactos", () => {
    expect(sameTelegramId("123456789", "123456789")).toBe(true);
  });

  it("ignora la @ cuando el profesional guardó un username", () => {
    // Solo importa para el caso —poco frecuente— de que el chat_id numérico
    // coincida dígito a dígito con lo guardado; lo normal es que NO matchee.
    expect(sameTelegramId("@123456789", "123456789")).toBe(true);
  });

  it("tolera espacios alrededor", () => {
    expect(sameTelegramId("  123456789  ", "123456789")).toBe(true);
  });

  it("ids distintos no matchean", () => {
    expect(sameTelegramId("123456789", "987654321")).toBe(false);
  });
});

describe("samePhone", () => {
  it("compara ignorando formato (+, espacios, guiones)", () => {
    expect(samePhone("+52 686 555 0123", "526865550123")).toBe(true);
  });

  it("tolera el troncal 521 de WhatsApp de por medio", () => {
    expect(samePhone("686 555 0123", "5216865550123")).toBe(true);
  });

  it("números distintos no matchean", () => {
    expect(samePhone("686 555 0123", "5216865559999")).toBe(false);
  });

  it("cadenas vacías o sin dígitos suficientes no matchean", () => {
    expect(samePhone("", "5216865550123")).toBe(false);
    expect(samePhone("123", "5216865550123")).toBe(false);
  });
});
