import { describe, expect, it } from "vitest";
import { sortByLoadThenIdle } from "@/server/agenda/availability";

const ids = [{ id: "melissa" }, { id: "elena" }];
const sort = (load: Record<string, number>, last: Record<string, number>) =>
  sortByLoadThenIdle(ids, (x) => x.id, new Map(Object.entries(load)), new Map(Object.entries(last))).map((x) => x.id);

describe("sortByLoadThenIdle", () => {
  it("gana quien tiene menos citas ese día", () => {
    expect(sort({ melissa: 2, elena: 1 }, {})).toEqual(["elena", "melissa"]);
  });
  it("en empate, gana quien lleva más tiempo sin cita (no el primero de la lista)", () => {
    expect(sort({}, { melissa: 2000, elena: 1000 })).toEqual(["elena", "melissa"]);
  });
  it("en empate, quien nunca tuvo cita va primero", () => {
    expect(sort({}, { melissa: 1000 })).toEqual(["elena", "melissa"]);
  });
  it("sin ningún dato, respeta el orden de la lista", () => {
    expect(sort({}, {})).toEqual(["melissa", "elena"]);
  });
  it("la carga manda sobre la antigüedad", () => {
    expect(sort({ elena: 1 }, { melissa: 2000, elena: 1000 })).toEqual(["melissa", "elena"]);
  });
});
