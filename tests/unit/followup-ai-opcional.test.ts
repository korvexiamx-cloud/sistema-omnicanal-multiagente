import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { detectFollowupPause } from "@/server/ai/followup-intent";

describe("seguimientos: texto fijo por defecto", () => {
  it("quién NO recibe seguimientos lo decide el código, sin modelo", () => {
    expect(detectFollowupPause("ya no me interesa, gracias")).toBe("declined");
    expect(detectFollowupPause("lo estoy evaluando")).toBe("evaluating");
    expect(detectFollowupPause("¿qué horarios tienen?")).toBeNull();
  });
  it("la migración agrega la bandera apagada por defecto y está en el journal", () => {
    const sql = readFileSync("drizzle/0116_seguimientos_ia_opcional.sql", "utf-8");
    expect(sql).toMatch(/"followup_ai" boolean DEFAULT false NOT NULL/);
    const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf-8")) as { entries: { idx: number; tag: string }[] };
    expect(journal.entries.some((e) => e.idx === 116 && e.tag === "0116_seguimientos_ia_opcional")).toBe(true);
    expect(journal.entries.filter((e) => e.tag === "0116_seguimientos_ia_opcional")).toHaveLength(1);
  });
  it("el barrido solo llama al modelo cuando el negocio lo encendió", () => {
    const src = readFileSync("src/server/ai/followups.ts", "utf-8");
    expect(src).toMatch(/ai \? await personalizeFollowup\(/);
  });
});

describe("seguimientos: fijo o IA por regla (0128)", () => {
  it("la migración copia el interruptor anterior a las dos reglas y está en el journal", () => {
    const sql = readFileSync("drizzle/0128_seguimiento_fijo_o_ia.sql", "utf-8");
    expect(sql).toMatch(/"retargeting_ai" boolean NOT NULL DEFAULT false/);
    expect(sql).toMatch(/"inactivity_ai" boolean NOT NULL DEFAULT false/);
    expect(sql).toMatch(/SET "retargeting_ai" = "followup_ai", "inactivity_ai" = "followup_ai"/);
    const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf-8")) as { entries: { idx: number; tag: string }[] };
    expect(journal.entries.filter((e) => e.tag === "0128_seguimiento_fijo_o_ia")).toHaveLength(1);
  });
  it("cada barrido lee SU interruptor, no el global", () => {
    const src = readFileSync("src/server/ai/followups.ts", "utf-8");
    const retarget = src.slice(src.indexOf("async function sweepRetargeting"), src.indexOf("async function sweepInactivity"));
    const inactivity = src.slice(src.indexOf("async function sweepInactivity"), src.indexOf("async function attemptFollowup"));
    expect(retarget).toContain("schema.agentProfile.retargetingAi");
    expect(inactivity).toContain("schema.agentProfile.inactivityAi");
    expect(retarget + inactivity).not.toContain("schema.agentProfile.followupAi");
  });
});
