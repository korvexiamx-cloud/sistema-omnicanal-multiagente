import { describe, expect, it } from "vitest";
import { windowStateFor } from "@/server/channels/capabilities";

const NOW = new Date("2026-10-14T20:00:00.000Z");
const ago = (h: number) => new Date(NOW.getTime() - h * 60 * 60 * 1000);
const ahead = (h: number) => new Date(NOW.getTime() + h * 60 * 60 * 1000);

describe("ventana para escribirle TEXTO LIBRE a un contacto, según el canal", () => {
  it("WhatsApp: 24 h desde su último mensaje; pasado eso, solo plantilla", () => {
    expect(windowStateFor("whatsapp", { lastInboundAt: ago(23), now: NOW })).toBe("open");
    expect(windowStateFor("whatsapp", { lastInboundAt: ago(25), now: NOW })).toBe("closed");
    expect(windowStateFor("whatsapp", { lastInboundAt: ago(100), now: NOW })).toBe("closed");
  });

  it("WhatsApp: el anuncio de 72 h NO amplía el texto libre (solo vuelve gratis las plantillas)", () => {
    expect(windowStateFor("whatsapp", { lastInboundAt: ago(30), adWindowUntil: ahead(40), now: NOW })).toBe("closed");
  });

  it("Instagram y Messenger: 24 h y, a mano, hasta 7 días con la etiqueta de agente humano", () => {
    for (const ch of ["instagram", "messenger"] as const) {
      expect(windowStateFor(ch, { lastInboundAt: ago(10), now: NOW })).toBe("open");
      expect(windowStateFor(ch, { lastInboundAt: ago(30), now: NOW })).toBe("tagged");
      expect(windowStateFor(ch, { lastInboundAt: ago(24 * 6), now: NOW })).toBe("tagged");
      expect(windowStateFor(ch, { lastInboundAt: ago(24 * 8), now: NOW })).toBe("closed");
    }
  });

  it("Instagram y Messenger: la ventana de un anuncio (72 h) mantiene el texto libre abierto", () => {
    for (const ch of ["instagram", "messenger"] as const) {
      expect(windowStateFor(ch, { lastInboundAt: ago(30), adWindowUntil: ahead(10), now: NOW })).toBe("open");
      // vencida: vuelve a la regla normal (con etiqueta)
      expect(windowStateFor(ch, { lastInboundAt: ago(30), adWindowUntil: ago(1), now: NOW })).toBe("tagged");
    }
  });

  it("Telegram y Correo no tienen ventana, sin importar cuánto haya pasado", () => {
    for (const ch of ["telegram", "email"] as const) {
      expect(windowStateFor(ch, { lastInboundAt: ago(24 * 90), now: NOW })).toBe("open");
      expect(windowStateFor(ch, { lastInboundAt: null, now: NOW })).toBe("open");
    }
  });

  it("sin ningún mensaje del cliente, los canales con ventana están cerrados", () => {
    for (const ch of ["whatsapp", "instagram", "messenger"] as const) {
      expect(windowStateFor(ch, { lastInboundAt: null, now: NOW })).toBe("closed");
    }
  });
});
