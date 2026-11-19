import { beforeEach, describe, expect, it, vi } from "vitest";
import { changePayload, EMPTY_CHANGE, noticeProblem } from "@/components/bookings/change-notice-fields";

/**
 * Cancelar o reprogramar una cita desde el CRM: motivo interno opcional, mensaje opcional para el cliente y aviso al
 * contacto por su chat. El aviso nunca lanza: si no sale, se devuelve el motivo para decírselo a quien lo hizo.
 */

const sendText = vi.fn();

class FakeSendError extends Error {
  code: string;
  constructor(code: string, message = code) {
    super(message);
    this.code = code;
  }
}

let conversationRows: { id: string }[] = [];

vi.mock("@/server/inbox/send", () => ({ sendText, SendError: FakeSendError }));
vi.mock("@/server/agenda/service", () => ({
  describeBooking: vi.fn().mockResolvedValue({}),
}));
vi.mock("@/server/agenda/settings", () => ({
  getSettings: vi.fn().mockResolvedValue({ cancelMessage: null, rescheduleMessage: null }),
}));
vi.mock("@/lib/booking-confirmation", () => ({
  effectiveTemplate: (custom: string | null, kind: string) => custom ?? `plantilla:${kind}`,
  renderConfirmation: (template: string) => `Aviso de ${template}`,
}));
vi.mock("@/lib/db/tenant", () => ({ scoped: (_c: unknown, _o: unknown, cond: unknown) => cond }));
vi.mock("@/lib/db", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["from", "where", "orderBy"]) chain[m] = () => chain;
  chain.limit = () => Promise.resolve(conversationRows);
  return {
    getDb: () => ({ select: () => chain }),
    schema: new Proxy({}, { get: (_t, name) => new Proxy({}, { get: (_t2, col) => `${String(name)}.${String(col)}` }) }),
  };
});

const base = {
  id: "bk_1",
  organizationId: "org_1",
  contactId: "ct_1",
  conversationId: "cv_1",
  kind: "session",
} as never;

describe("aviso al contacto al cancelar o reprogramar", () => {
  beforeEach(() => {
    sendText.mockReset();
    sendText.mockResolvedValue({ messageId: "m1" });
    conversationRows = [];
  });

  it("manda la plantilla del negocio y, debajo, el mensaje que escribió la persona", async () => {
    const { noticeContactOfBookingChange } = await import("@/server/agenda/contact-notice");
    const res = await noticeContactOfBookingChange({
      organizationId: "org_1",
      booking: base,
      kind: "cancel",
      clientMessage: "  Una disculpa, ¿te acomoda otro día?  ",
      sentByUserId: "u_1",
    });
    expect(res).toEqual({ sent: true });
    expect(sendText).toHaveBeenCalledTimes(1);
    const arg = sendText.mock.calls[0]![0] as { conversationId: string; text: string; sentByUserId: string };
    expect(arg.conversationId).toBe("cv_1");
    expect(arg.sentByUserId).toBe("u_1");
    expect(arg.text).toBe("Aviso de plantilla:cancel\n\nUna disculpa, ¿te acomoda otro día?");
  });

  it("al reprogramar usa la plantilla de reagendamiento y sin mensaje manda solo el aviso", async () => {
    const { noticeContactOfBookingChange } = await import("@/server/agenda/contact-notice");
    await noticeContactOfBookingChange({ organizationId: "org_1", booking: base, kind: "reschedule" });
    expect((sendText.mock.calls[0]![0] as { text: string }).text).toBe("Aviso de plantilla:reschedule");
  });

  it("sin chat en la cita busca el más reciente del contacto y, si no hay, lo dice", async () => {
    const { noticeContactOfBookingChange } = await import("@/server/agenda/contact-notice");
    const noChat = { ...(base as object), conversationId: null } as never;

    conversationRows = [{ id: "cv_latest" }];
    expect(await noticeContactOfBookingChange({ organizationId: "org_1", booking: noChat, kind: "cancel" })).toEqual({ sent: true });
    expect((sendText.mock.calls[0]![0] as { conversationId: string }).conversationId).toBe("cv_latest");

    sendText.mockClear();
    conversationRows = [];
    expect(await noticeContactOfBookingChange({ organizationId: "org_1", booking: noChat, kind: "cancel" })).toEqual({
      sent: false,
      reason: "no_conversation",
    });
    expect(sendText).not.toHaveBeenCalled();
  });

  it("respeta la ventana de cada canal ANTES de intentar el envío", async () => {
    const { noticeContactOfBookingChange } = await import("@/server/agenda/contact-notice");
    const hoursAgo = (h: number) => new Date(Date.now() - h * 60 * 60 * 1000);
    const conv = (channel: string, h: number, adWindowUntil: Date | null = null) => [
      { id: "cv_1", channel, lastInboundAt: hoursAgo(h), adWindowUntil, isTest: false },
    ];
    const run = () => noticeContactOfBookingChange({ organizationId: "org_1", booking: base, kind: "cancel" });

    // WhatsApp con más de 24 h: no se intenta
    conversationRows = conv("whatsapp", 30);
    expect(await run()).toEqual({ sent: false, reason: "window_closed", channel: "whatsapp" });
    expect(sendText).not.toHaveBeenCalled();

    // Instagram a las 30 h: sale (con la etiqueta de agente humano); a los 8 días ya no
    conversationRows = conv("instagram", 30);
    expect(await run()).toEqual({ sent: true });
    sendText.mockClear();
    conversationRows = conv("messenger", 24 * 8);
    expect(await run()).toEqual({ sent: false, reason: "window_closed", channel: "messenger" });
    expect(sendText).not.toHaveBeenCalled();

    // Instagram con la ventana de un anuncio abierta: sale aunque pasaron 8 días
    conversationRows = conv("instagram", 24 * 8, new Date(Date.now() + 60 * 60 * 1000));
    expect(await run()).toEqual({ sent: true });

    // Telegram y Correo: sin ventana
    for (const ch of ["telegram", "email"]) {
      sendText.mockClear();
      conversationRows = conv(ch, 24 * 90);
      expect(await run()).toEqual({ sent: true });
    }
  });

  it("una conversación de prueba nunca se avisa", async () => {
    const { noticeContactOfBookingChange } = await import("@/server/agenda/contact-notice");
    conversationRows = [
      { id: "cv_1", channel: "telegram", lastInboundAt: new Date(), adWindowUntil: null, isTest: true },
    ] as never;
    expect(await noticeContactOfBookingChange({ organizationId: "org_1", booking: base, kind: "cancel" })).toEqual({
      sent: false,
      reason: "test",
      channel: "telegram",
    });
    expect(sendText).not.toHaveBeenCalled();
  });

  it("un bloqueo o una cita sin contacto no avisa a nadie", async () => {
    const { noticeContactOfBookingChange } = await import("@/server/agenda/contact-notice");
    for (const booking of [
      { ...(base as object), kind: "block" },
      { ...(base as object), contactId: null },
    ]) {
      expect(await noticeContactOfBookingChange({ organizationId: "org_1", booking: booking as never, kind: "cancel" })).toEqual({
        sent: false,
        reason: "no_contact",
      });
    }
    expect(sendText).not.toHaveBeenCalled();
  });

  it("si el envío falla NO lanza: devuelve el motivo (ventana de 24 h, bloqueado, desconectado, prueba)", async () => {
    const { noticeContactOfBookingChange } = await import("@/server/agenda/contact-notice");
    const cases: [string, string][] = [
      ["window_closed", "window_closed"],
      ["contact_blocked", "blocked"],
      ["not_connected", "not_connected"],
      ["reconnect_required", "not_connected"],
      ["sandbox_violation", "test"],
      ["meta_error", "error"],
    ];
    for (const [code, reason] of cases) {
      sendText.mockRejectedValueOnce(new FakeSendError(code));
      expect(await noticeContactOfBookingChange({ organizationId: "org_1", booking: base, kind: "cancel" })).toEqual({
        sent: false,
        reason,
      });
    }
    sendText.mockRejectedValueOnce(new Error("boom"));
    expect(await noticeContactOfBookingChange({ organizationId: "org_1", booking: base, kind: "cancel" })).toEqual({
      sent: false,
      reason: "error",
    });
  });
});

describe("formulario de motivo y aviso (pantalla)", () => {
  it("por defecto avisa al cliente, y el motivo y el mensaje salen vacíos si no se escribieron", () => {
    expect(changePayload(EMPTY_CHANGE, true)).toEqual({ reason: undefined, clientMessage: undefined, notify: true });
  });

  it("manda el motivo y el mensaje recortados", () => {
    expect(changePayload({ reason: "  Se enfermó el doctor ", clientMessage: " Lo sentimos ", notify: true }, true)).toEqual({
      reason: "Se enfermó el doctor",
      clientMessage: "Lo sentimos",
      notify: true,
    });
  });

  it("sin avisar no manda el mensaje al cliente, pero el motivo interno sí", () => {
    expect(changePayload({ reason: "Interno", clientMessage: "No debe salir", notify: false }, true)).toEqual({
      reason: "Interno",
      clientMessage: undefined,
      notify: false,
    });
  });

  it("un bloqueo (sin contacto) nunca pide aviso", () => {
    expect(changePayload({ reason: "Mantenimiento", clientMessage: "x", notify: true }, false)).toEqual({
      reason: "Mantenimiento",
      clientMessage: undefined,
      notify: false,
    });
  });

  it("explica por qué no se pudo avisar y calla cuando salió bien o no se pidió", () => {
    expect(noticeProblem({ sent: true }, "canceló")).toBeNull();
    expect(noticeProblem(null, "canceló")).toBeNull();
    expect(noticeProblem({ sent: false, reason: "window_closed" }, "canceló")).toMatch(/24 horas/);
    expect(noticeProblem({ sent: false, reason: "window_closed", channel: "whatsapp" }, "canceló")).toMatch(/24 horas.*plantilla/);
    expect(noticeProblem({ sent: false, reason: "window_closed", channel: "instagram" }, "canceló")).toMatch(/7 días.*Instagram/);
    expect(noticeProblem({ sent: false, reason: "window_closed", channel: "messenger" }, "canceló")).toMatch(/7 días.*Messenger/);
    expect(noticeProblem({ sent: false, reason: "no_conversation" }, "reprogramó")).toMatch(/reprogramó.*no se le pudo avisar/);
  });
});
