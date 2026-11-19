import { describe, expect, it } from "vitest";
import { applyTagMove } from "@/lib/tag-board";

describe("applyTagMove", () => {
  const cols = { a: ["c1", "c2"], b: ["c3"], none: ["c4"] };

  it("quita de la columna de origen y pone arriba en la de destino", () => {
    const r = applyTagMove(cols, "c1", "a", "b");
    expect(r.a).toEqual(["c2"]);
    expect(r.b).toEqual(["c1", "c3"]);
  });
  it("de «Sin etiqueta» a una etiqueta", () => {
    const r = applyTagMove(cols, "c4", "none", "a");
    expect(r.none).toEqual([]);
    expect(r.a).toEqual(["c4", "c1", "c2"]);
  });
  it("no duplica si ya estaba en el destino", () => {
    const r = applyTagMove({ a: ["c1"], b: ["c1"] }, "c1", "a", "b");
    expect(r.b).toEqual(["c1"]);
  });
  it("misma columna no cambia nada y no muta el original", () => {
    expect(applyTagMove(cols, "c1", "a", "a")).toBe(cols);
    applyTagMove(cols, "c1", "a", "b");
    expect(cols.a).toEqual(["c1", "c2"]);
  });
});
