import { describe, expect, it } from "vitest";
import { formatWaiting, overdueMinutes } from "@/lib/inbox-sla";

const now = Date.parse("2026-10-02T12:00:00Z");
const ago = (min: number) => new Date(now - min * 60000).toISOString();
const base = { aiEnabled: true, handoffAt: null, lastInboundAt: null, lastOutboundAt: null };

describe("overdueMinutes", () => {
  it("no aplica si la IA atiende", () => {
    expect(overdueMinutes({ ...base, lastInboundAt: ago(120) }, now)).toBeNull();
  });
  it("aplica con handoff y el cliente esperando", () => {
    expect(overdueMinutes({ ...base, handoffAt: ago(200), lastInboundAt: ago(45) }, now)).toBe(45);
  });
  it("aplica con la IA apagada", () => {
    expect(overdueMinutes({ ...base, aiEnabled: false, lastInboundAt: ago(30), lastOutboundAt: ago(90) }, now)).toBe(30);
  });
  it("no aplica si ya se contestó", () => {
    expect(overdueMinutes({ ...base, handoffAt: ago(200), lastInboundAt: ago(45), lastOutboundAt: ago(10) }, now)).toBeNull();
  });
  it("con atención humana, el aviso de la IA al escalar no cuenta como respuesta", () => {
    expect(
      overdueMinutes({ ...base, handoffAt: ago(40), lastInboundAt: ago(45), lastOutboundAt: ago(39), awaitingHuman: true }, now)
    ).toBe(45);
  });
  it("con atención humana, si una persona ya contestó no aplica", () => {
    expect(
      overdueMinutes({ ...base, handoffAt: ago(200), lastInboundAt: ago(45), lastOutboundAt: ago(10), awaitingHuman: false }, now)
    ).toBeNull();
  });
  it("no aplica antes del umbral", () => {
    expect(overdueMinutes({ ...base, handoffAt: ago(60), lastInboundAt: ago(5) }, now)).toBeNull();
  });
});

describe("formatWaiting", () => {
  it("formatea", () => {
    expect(formatWaiting(25)).toBe("25 min");
    expect(formatWaiting(180)).toBe("3 h");
    expect(formatWaiting(2880)).toBe("2 d");
  });
});
