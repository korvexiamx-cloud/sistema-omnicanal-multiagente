import { describe, expect, it } from "vitest";
import { FIXED_STAGES } from "@/lib/pipeline-fixed";
import { summarizeOpen, type StageTotals } from "@/lib/pipeline-totals";

describe("etapas fijas del pipeline", () => {
  it("son 5, en este orden y todas en mayúsculas", () => {
    expect(FIXED_STAGES.map((s) => s.name)).toEqual([
      "NUEVO",
      "EN CONVERSACIÓN",
      "INTERESADO",
      "CLIENTE",
      "PERDIDO",
    ]);
    for (const s of FIXED_STAGES) expect(s.name).toBe(s.name.toUpperCase());
  });

  it("ya no hay etapa del equipo: las personas del equipo no tienen trato", () => {
    expect(FIXED_STAGES.some((s) => s.isStaff)).toBe(false);
    expect(FIXED_STAGES.map((s) => s.name)).not.toContain("STAFF");
  });

  it("hay exactamente una etapa ganada y una perdida", () => {
    expect(FIXED_STAGES.filter((s) => s.kind === "won")).toHaveLength(1);
    expect(FIXED_STAGES.filter((s) => s.kind === "lost")).toHaveLength(1);
  });
});

describe("Pipeline abierto no cuenta al equipo", () => {
  const t = (stageId: string, kind: StageTotals["kind"], count: number, isStaff = false): StageTotals => ({
    stageId,
    kind,
    isStaff,
    count,
    totalCents: 0,
    withoutAmount: 0,
    otherCurrency: 0,
  });

  it("suma solo etapas abiertas que no son STAFF", () => {
    const totals = [t("a", "open", 3), t("b", "open", 2), t("w", "won", 4), t("s", "open", 5, true), t("l", "lost", 1)];
    expect(summarizeOpen(totals).deals).toBe(5);
  });
});
