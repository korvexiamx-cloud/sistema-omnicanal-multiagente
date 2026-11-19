import { describe, expect, it } from "vitest";
import { autoAdvanceStage } from "@/server/ai/actions";

const stages = [
  { id: "n", kind: "open" as const },
  { id: "c", kind: "open" as const },
  { id: "i", kind: "open" as const },
  { id: "p", kind: "lost" as const },
];

describe("autoAdvanceStage", () => {
  it("mueve de la primera etapa abierta a la siguiente", () => {
    expect(autoAdvanceStage(stages, "n")).toBe("c");
  });
  it("no mueve si ya salió de la primera etapa", () => {
    expect(autoAdvanceStage(stages, "c")).toBeNull();
    expect(autoAdvanceStage(stages, "p")).toBeNull();
  });
  it("no mueve sin lead o con una sola etapa abierta", () => {
    expect(autoAdvanceStage(stages, null)).toBeNull();
    expect(autoAdvanceStage(stages.slice(0, 1), "n")).toBeNull();
  });
});
