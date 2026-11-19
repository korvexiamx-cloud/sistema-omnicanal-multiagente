import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MIN_CHARGE_CENTS, chargeAmounts, chargeFactors, ivaCents, shouldCharge, withIvaCents } from "@/lib/usage-charge";

describe("a quién se le cobra el consumo de IA y voz", () => {
  it("la IA del operador se cobra con el multiplicador; con llave propia no se cobra", () => {
    expect(chargeFactors({ aiMode: "operator", aiMultiplier: 3, hasFishKey: false, voiceMultiplier: 1 })).toEqual({ ai: 3, voice: 0 });
    expect(chargeFactors({ aiMode: "own", aiMultiplier: 3, hasFishKey: false, voiceMultiplier: 1 })).toEqual({ ai: 0, voice: 0 });
  });

  it("la voz de Fish solo se cobra si el operador cargó esa key, con su propio multiplicador", () => {
    expect(chargeFactors({ aiMode: "operator", aiMultiplier: 2, hasFishKey: true, voiceMultiplier: 4 })).toEqual({ ai: 2, voice: 4 });
  });

  it("un multiplicador menor a 1 cuenta como 1: nunca se cobra por debajo del costo", () => {
    expect(chargeFactors({ aiMode: "operator", aiMultiplier: 0.2, hasFishKey: true, voiceMultiplier: 0 })).toEqual({ ai: 1, voice: 1 });
  });
});

describe("cuánto se le cobra", () => {
  const factors = { ai: 2, voice: 3 };

  it("OpenAI y Fish se multiplican cada uno y se suman, en dólares y en pesos", () => {
    // $5 de IA ×2 = $10 y $1 de Fish ×3 = $3: $13 a $20 el dólar.
    const r = chargeAmounts({ aiCostMicroUsd: 5_000_000, fishCostMicroUsd: 1_000_000, factors, usdMxnRate: 20 });
    expect(r.aiBilledUsd).toBe(10);
    expect(r.voiceBilledUsd).toBe(3);
    expect(r.subtotalUsdCents).toBe(1300);
    expect(r.subtotalMxnCents).toBe(26000);
  });

  it("sin consumo o con factor 0 no hay nada que cobrar", () => {
    expect(chargeAmounts({ aiCostMicroUsd: 0, fishCostMicroUsd: 0, factors, usdMxnRate: 20 }).subtotalMxnCents).toBe(0);
    expect(chargeAmounts({ aiCostMicroUsd: 9e9, fishCostMicroUsd: 9e9, factors: { ai: 0, voice: 0 }, usdMxnRate: 20 }).subtotalMxnCents).toBe(0);
  });

  it("un costo negativo (dato roto) no resta del total", () => {
    expect(chargeAmounts({ aiCostMicroUsd: -5_000_000, fishCostMicroUsd: 0, factors, usdMxnRate: 20 }).subtotalMxnCents).toBe(0);
  });

  it("el IVA es el mismo 16% de la mensualidad", () => {
    expect(ivaCents(10000)).toBe(1600);
    expect(withIvaCents(10000)).toBe(11600);
    expect(withIvaCents(0)).toBe(0);
  });

  it("lo que no llega al mínimo se acumula para la siguiente factura", () => {
    expect(shouldCharge(MIN_CHARGE_CENTS - 1)).toBe(false);
    expect(shouldCharge(MIN_CHARGE_CENTS)).toBe(true);
  });
});

describe("migración 0174", () => {
  const sql = readFileSync(join(__dirname, "..", "..", "drizzle", "0174_ia_del_operador_y_cobro_consumo.sql"), "utf8");

  it("los negocios que ya existían arrancan «cobrado hasta» hoy: su historial no se cobra otra vez", () => {
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS "usage_billed_upto" timestamp NOT NULL DEFAULT now\(\)/);
  });

  it("solo pasa «pendiente» al operador; lo elegido como propio no se toca", () => {
    expect(sql).toMatch(/SET "ai_source" = 'operator' WHERE "ai_source" = 'pendiente'/);
    expect(sql).toMatch(/SET "voice_source" = 'operator' WHERE "voice_source" = 'pendiente'/);
    expect(sql).not.toMatch(/DELETE|DROP TABLE|TRUNCATE/i);
  });
});
