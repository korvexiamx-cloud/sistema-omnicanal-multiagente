import { describe, expect, it } from "vitest";
import { parseRequestedTime, resolveChosenSlot } from "@/server/agenda/requested-time";

const TZ = "America/Mexico_City"; // UTC-6 todo el año
const at = (hhmmLocal: string) => {
  const [h, m] = hhmmLocal.split(":").map(Number);
  return new Date(Date.UTC(2026, 9, 8, h! + 6, m)).toISOString();
};
const offers = ["09:00", "09:30", "13:00", "14:00", "14:30", "18:00"].map((t) => ({
  startUtc: at(t),
  label: `jueves ${t}`,
}));

describe("parseRequestedTime", () => {
  it.each([
    ["18:00", 18, 0, null],
    ["a las 2 de la tarde", 2, 0, "pm"],
    ["2 pm", 2, 0, "pm"],
    ["6 de la tarde por favor", 6, 0, "pm"],
    ["las 2 y media", 2, 30, null],
    ["2", 2, 0, null],
    ["a las 9 de la mañana", 9, 0, "am"],
  ])("%s", (text, hour, minute, period) => {
    expect(parseRequestedTime(text)).toEqual({ hour, minute, period });
  });
  it("no confunde frases largas con una hora", () => {
    expect(parseRequestedTime("tengo 2 hijos y quiero información")).toBeNull();
    expect(parseRequestedTime("hola")).toBeNull();
  });
});

describe("resolveChosenSlot", () => {
  it("'2' → 14:00 porque solo existe 14:00 (no 02:00)", () => {
    expect(resolveChosenSlot("2", offers, TZ)?.startUtc).toBe(at("14:00"));
  });
  it("'6 de la tarde' → 18:00", () => {
    expect(resolveChosenSlot("A las 6 de la tarde por favor", offers, TZ)?.startUtc).toBe(at("18:00"));
  });
  it("'18:00' y '14' también", () => {
    expect(resolveChosenSlot("18:00", offers, TZ)?.startUtc).toBe(at("18:00"));
    expect(resolveChosenSlot("14", offers, TZ)?.startUtc).toBe(at("14:00"));
  });
  it("'9' → 09:00 (mañana, única opción)", () => {
    expect(resolveChosenSlot("9", offers, TZ)?.startUtc).toBe(at("09:00"));
  });
  it("hora que no se ofreció → null", () => {
    expect(resolveChosenSlot("a las 4 de la tarde", offers, TZ)).toBeNull();
  });
  it("ambigua entre dos horarios ofrecidos → null", () => {
    const amb = [...offers, { startUtc: at("01:00"), label: "jueves 01:00" }];
    expect(resolveChosenSlot("1", amb, TZ)).toBeNull();
  });
});
