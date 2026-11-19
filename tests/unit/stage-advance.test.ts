import { describe, expect, it } from "vitest";
import { isBookingTarget, nextOpenStage } from "@/lib/stage-advance";

const stages = [
  { id: "n", position: 0, kind: "open" as const },
  { id: "c", position: 1, kind: "open" as const },
  { id: "i", position: 2, kind: "open" as const },
  { id: "w", position: 3, kind: "won" as const },
  { id: "s", position: 4, kind: "open" as const, isStaff: true },
  { id: "p", position: 5, kind: "lost" as const },
];

describe("nextOpenStage", () => {
  it("avanza a la siguiente etapa abierta", () => {
    expect(nextOpenStage(stages, "n")?.id).toBe("c");
    expect(nextOpenStage(stages, "c")?.id).toBe("i");
  });
  it("desde la última de venta NO cae en STAFF", () => {
    expect(nextOpenStage(stages, "i")).toBeNull();
  });
  it("no mueve desde ganada, STAFF, perdida ni etapa desconocida", () => {
    expect(nextOpenStage(stages, "w")).toBeNull();
    expect(nextOpenStage(stages, "s")).toBeNull();
    expect(nextOpenStage(stages, "p")).toBeNull();
    expect(nextOpenStage(stages, "zzz")).toBeNull();
  });
});

describe("isBookingTarget", () => {
  it("rechaza perdida y STAFF", () => {
    expect(isBookingTarget({ kind: "lost" })).toBe(false);
    expect(isBookingTarget({ kind: "open", isStaff: true })).toBe(false);
    expect(isBookingTarget({ kind: "won" })).toBe(true);
    expect(isBookingTarget({ kind: "open" })).toBe(true);
  });
});
