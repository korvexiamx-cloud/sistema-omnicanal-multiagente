import { describe, expect, it } from "vitest";
import { agentMaySendPaymentLinks } from "@/server/payments/agent-gate";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("interruptor por agente: links de pago", () => {
  it("con proveedor conectado y el interruptor encendido a propósito, puede cobrar", () => {
    expect(agentMaySendPaymentLinks(true, true)).toBe(true);
  });

  it("apagado (el valor de fábrica) o sin dato, el agente NO puede cobrar aunque el negocio tenga el proveedor conectado", () => {
    expect(agentMaySendPaymentLinks(true, false)).toBe(false);
    expect(agentMaySendPaymentLinks(true, undefined)).toBe(false);
    expect(agentMaySendPaymentLinks(true, null)).toBe(false);
  });

  it("sin proveedor conectado nunca puede cobrar, esté como esté el interruptor", () => {
    expect(agentMaySendPaymentLinks(false, true)).toBe(false);
    expect(agentMaySendPaymentLinks(false, false)).toBe(false);
    expect(agentMaySendPaymentLinks(false, undefined)).toBe(false);
  });

  it("el pipeline usa la regla (la acción de cobro y su bloque del prompt dependen de ella)", () => {
    const pipeline = readFileSync(join(__dirname, "..", "..", "src", "server", "ai", "pipeline.ts"), "utf8");
    expect(pipeline).toMatch(/agentMaySendPaymentLinks\(paymentProvider !== null, profile\.paymentLinksEnabled\)/);
    expect(pipeline).toMatch(/pagos,\s*\n?/);
  });

  it("la 0173 solo cambia el valor de fábrica a apagado: los agentes que ya existen no se tocan", () => {
    const sql = readFileSync(join(__dirname, "..", "..", "drizzle", "0173_links_de_pago_apagados.sql"), "utf8");
    expect(sql).toMatch(/ALTER COLUMN "payment_links_enabled" SET DEFAULT false/);
    expect(sql).not.toMatch(/UPDATE|DELETE|DROP/i);
  });

  it("la migración 0172 solo agregó la columna (los agentes que ya existían quedaron encendidos)", () => {
    const sql = readFileSync(join(__dirname, "..", "..", "drizzle", "0172_agente_links_de_pago.sql"), "utf8");
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS "payment_links_enabled" boolean NOT NULL DEFAULT true/);
    expect(sql).not.toMatch(/UPDATE|DELETE|DROP TABLE/i);
  });
});
