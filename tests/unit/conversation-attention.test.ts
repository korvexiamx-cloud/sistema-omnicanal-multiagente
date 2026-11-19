import { describe, expect, it } from "vitest";
import { isAwaitingHuman } from "@/lib/conversation-attention";

const t = (min: number) => new Date(Date.UTC(2026, 9, 3, 12, min));

describe("isAwaitingHuman (punto rojo de la Bandeja)", () => {
  it("sin atención humana, nunca espera", () => {
    expect(isAwaitingHuman({ handoffAt: null, lastInboundAt: t(5), lastHumanReplyAt: null })).toBe(false);
    expect(isAwaitingHuman({ handoffAt: null, lastInboundAt: t(5), lastHumanReplyAt: t(1) })).toBe(false);
  });

  it("pidió atención humana y nadie ha contestado: espera", () => {
    expect(isAwaitingHuman({ handoffAt: t(10), lastInboundAt: t(9), lastHumanReplyAt: null })).toBe(true);
  });

  it("una persona contestó DESPUÉS de pedirla: deja de esperar", () => {
    expect(isAwaitingHuman({ handoffAt: t(10), lastInboundAt: t(9), lastHumanReplyAt: t(15) })).toBe(false);
  });

  it("si el cliente escribe otra vez tras esa respuesta, vuelve a esperar", () => {
    expect(isAwaitingHuman({ handoffAt: t(10), lastInboundAt: t(20), lastHumanReplyAt: t(15) })).toBe(true);
  });

  it("una respuesta humana ANTERIOR al aviso no cuenta", () => {
    expect(isAwaitingHuman({ handoffAt: t(10), lastInboundAt: t(9), lastHumanReplyAt: t(2) })).toBe(true);
  });

  it("cliente sin mensajes entrantes registrados y ya contestado: no espera", () => {
    expect(isAwaitingHuman({ handoffAt: t(10), lastInboundAt: null, lastHumanReplyAt: t(12) })).toBe(false);
  });
});
