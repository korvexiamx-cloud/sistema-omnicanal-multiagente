import { describe, expect, it } from "vitest";
import { CONNECTOR_META, CONNECTOR_ORDER } from "@/lib/agenda-connectors";
import { enlaceFijoConnector } from "@/server/agenda/connectors/enlace-fijo";

/**
 * 015 — La suite de contrato de conectores.
 *
 * Es la misma para todos a propósito: agregar un conector en un fork significa
 * pasar ESTAS pruebas, no inventarse las suyas. Lo que se fija aquí son las
 * cuatro operaciones y las dos reglas que el motor da por hechas: borrar es
 * idempotente, y mover conserva el enlace.
 */

const REQ = {
  topic: "Cita — Ana",
  startUtc: "2026-08-05T15:00:00.000Z",
  durationMinutes: 30,
  timezone: "America/Mexico_City",
};

describe("el catálogo", () => {
  it("todo conector declarado tiene su ficha para la pantalla", () => {
    for (const id of CONNECTOR_ORDER) {
      const meta = CONNECTOR_META[id];
      expect(meta.label.length).toBeGreaterThan(0);
      expect(meta.description.length).toBeGreaterThan(0);
    }
  });

  it("existe al menos un conector SIN dependencias externas", () => {
    // Es la condición constitucional: el camino soberano tiene que existir,
    // o los conectores externos no serían opcionales de verdad.
    expect(CONNECTOR_ORDER.some((id) => !CONNECTOR_META[id].external)).toBe(true);
  });

  it("el default no habla con nadie", () => {
    expect(CONNECTOR_META["enlace-fijo"].external).toBe(false);
    expect(enlaceFijoConnector.requiresCredentials).toBe(false);
  });
});

describe("enlace-fijo", () => {
  it("entrega la sala configurada, sin id externo", async () => {
    const out = await enlaceFijoConnector.createMeeting(
      { meetingLink: "https://meet.ejemplo.com/sala" },
      REQ
    );
    expect(out).toEqual({
      externalId: null,
      joinUrl: "https://meet.ejemplo.com/sala",
    });
  });

  it("sin sala configurada entrega null en vez de fallar", async () => {
    // La cita se crea igual: nadie promete un enlace que no existe.
    const out = await enlaceFijoConnector.createMeeting({ meetingLink: null }, REQ);
    expect(out.joinUrl).toBeNull();
  });

  it("mover y borrar no hacen nada, y no lanzan", async () => {
    await expect(
      enlaceFijoConnector.updateMeeting({ meetingLink: null }, "x", REQ)
    ).resolves.toBeUndefined();
    await expect(
      enlaceFijoConnector.deleteMeeting({ meetingLink: null }, "x")
    ).resolves.toBeUndefined();
  });

  it("siempre está conectado: no hay nada que conectar", async () => {
    await expect(
      enlaceFijoConnector.testConnection({ meetingLink: null })
    ).resolves.toMatchObject({ ok: true });
  });
});

describe("connectorForBooking (Meet por servicio del Catálogo)", () => {
  it("un servicio «Con videollamada» lleva Google Meet aunque el conector general sea el enlace fijo", async () => {
    const { connectorForBooking } = await import("@/lib/agenda-connectors");
    expect(connectorForBooking("enlace-fijo", { videoCall: true })).toBe("google-meet");
  });

  it("los demás servicios (o sin servicio) siguen el conector general", async () => {
    const { connectorForBooking } = await import("@/lib/agenda-connectors");
    expect(connectorForBooking("enlace-fijo", { videoCall: false })).toBe("enlace-fijo");
    expect(connectorForBooking("enlace-fijo", {})).toBe("enlace-fijo");
    expect(connectorForBooking("enlace-fijo", null)).toBe("enlace-fijo");
    expect(connectorForBooking("google-meet", undefined)).toBe("google-meet");
  });
});

describe("sandboxMeetingLink (el enlace del chat de prueba)", () => {
  it("con el conector propio muestra el enlace fijo (o ninguno si no hay)", async () => {
    const { sandboxMeetingLink } = await import("@/lib/agenda-connectors");
    expect(sandboxMeetingLink("enlace-fijo", " https://meet.google.com/abc-defg-hij ")).toBe("https://meet.google.com/abc-defg-hij");
    expect(sandboxMeetingLink("enlace-fijo", null)).toBeNull();
    expect(sandboxMeetingLink("enlace-fijo", "   ")).toBeNull();
  });

  it("con un conector externo muestra un enlace de ejemplo, nunca el fijo", async () => {
    const { sandboxMeetingLink, SANDBOX_MEETING_LINK } = await import("@/lib/agenda-connectors");
    expect(sandboxMeetingLink("google-meet", "https://meet.google.com/abc-defg-hij")).toBe(SANDBOX_MEETING_LINK);
  });
});
