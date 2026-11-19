import { describe, expect, it } from "vitest";
import { parseStagesText, stagesToText, type StageLike } from "@/lib/agent-text";

const stages: StageLike[] = [
  { id: "s1", name: "Nuevo", kind: "open", agentInstructions: "Preséntate", retargetingMessage: null, inactivityMessage: null },
  { id: "s2", name: "Ganado", kind: "won", agentInstructions: null, retargetingMessage: null, inactivityMessage: null },
];

describe("etapas ↔ texto", () => {
  it("ida y vuelta sin cambios no genera updates", () => {
    const r = parseStagesText(stagesToText(stages), stages);
    expect(r).toEqual({ ok: true, updates: [] });
  });
  it("detecta solo lo que cambió", () => {
    const text = stagesToText(stages).replace("Preséntate", "Preséntate y pregunta el nombre");
    const r = parseStagesText(text, stages);
    expect(r).toMatchObject({ ok: true, updates: [{ stageId: "s1", field: "agentInstructions", value: "Preséntate y pregunta el nombre" }] });
  });
  it("vaciar una sección la limpia (null)", () => {
    const text = stagesToText(stages).replace("Preséntate", "");
    expect(parseStagesText(text, stages)).toMatchObject({ ok: true, updates: [{ field: "agentInstructions", value: null }] });
  });
  it("etapa desconocida y límites dan error", () => {
    expect(parseStagesText("=== ETAPA: Otra ===\n[INSTRUCCIONES]\nx", stages).ok).toBe(false);
    const long = `=== ETAPA: Nuevo ===\n[INSTRUCCIONES]\n${"a".repeat(2001)}`;
    expect(parseStagesText(long, stages).ok).toBe(false);
  });
  it("el texto de las etapas ya no trae retargeting ni seguimiento", () => {
    expect(stagesToText(stages)).not.toMatch(/RETARGETING|SEGUIMIENTO/);
  });
  it("acepta nombre con otra mayúscula/acento", () => {
    expect(parseStagesText("=== ETAPA: nuevo ===\n[INSTRUCCIONES]\nPreséntate", stages)).toEqual({ ok: true, updates: [] });
  });
});
