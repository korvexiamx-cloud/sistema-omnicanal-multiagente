import { describe, expect, it } from "vitest";
import { DEFAULT_DESIGN, slotViews, stampDatesFromEvents, type StampEventLite } from "@/lib/loyalty";

const D = { ...DEFAULT_DESIGN }; // 8 casillas, premios en la 4 y la 8
const day = (n: number) => new Date(Date.UTC(2026, 9, n, 12)).toISOString();
const stamp = (n: number, amount = 1): StampEventLite => ({ kind: "stamp", amount, slot: null, at: day(n) });

describe("fecha de cada sello", () => {
  it("cada sello lleva el día en que se puso, en orden", () => {
    const dates = stampDatesFromEvents([stamp(2), stamp(5), stamp(9)], D, 3);
    expect(dates).toEqual([day(2), day(5), day(9)]);
  });

  it("varios sellos en una sola vez comparten fecha", () => {
    expect(stampDatesFromEvents([stamp(3, 2)], D, 2)).toEqual([day(3), day(3)]);
  });

  it("quitar un sello descarta el último", () => {
    const events: StampEventLite[] = [stamp(2), stamp(5), { kind: "unstamp", amount: 1, slot: null, at: day(6) }];
    expect(stampDatesFromEvents(events, D, 1)).toEqual([day(2)]);
  });

  it("un sello puesto con fecha pasada se acomoda por orden cronológico", () => {
    expect(stampDatesFromEvents([stamp(9), stamp(1)], D, 2)).toEqual([day(1), day(9)]);
  });

  it("al canjear el último premio de una tarjeta llena empieza otro ciclo", () => {
    const events: StampEventLite[] = [
      stamp(1, 8),
      { kind: "redeem", amount: 0, slot: 4, at: day(10) },
      { kind: "redeem", amount: 0, slot: 8, at: day(11) },
      stamp(12),
    ];
    expect(stampDatesFromEvents(events, D, 1)).toEqual([day(12)]);
  });

  it("canjear un premio a medias NO reinicia la tarjeta", () => {
    const events: StampEventLite[] = [stamp(1, 4), { kind: "redeem", amount: 0, slot: 4, at: day(5) }];
    expect(stampDatesFromEvents(events, D, 4)).toEqual([day(1), day(1), day(1), day(1)]);
  });

  it("tarjetas anteriores al historial: lo que no se sabe va en null y siempre sale una fecha por sello", () => {
    expect(stampDatesFromEvents([stamp(7)], D, 3)).toEqual([null, null, day(7)]);
    expect(stampDatesFromEvents([], D, 0)).toEqual([]);
  });

  it("la tarjeta dibujada recibe la fecha solo en las casillas selladas", () => {
    const views = slotViews(D, { stamps: 2, redeemed: [], cycles: 0, stampDates: [day(1), day(2)] });
    expect(views[0]?.date).toBe(day(1));
    expect(views[1]?.date).toBe(day(2));
    expect(views[2]?.date).toBeNull();
  });
});
