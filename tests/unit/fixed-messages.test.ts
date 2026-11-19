import { describe, expect, it } from "vitest";
import {
  FIXED_MESSAGES,
  fixedAttachmentsOf,
  fixedMessage,
  messageTemplate,
  parseFixedAttachments,
  parseFixedMessages,
  withExtraLines,
  renderMessage,
  validateRecognizable,
} from "@/lib/fixed-messages";
import { CANCEL_CONFIRM_PREFIX, RESCHEDULE_INTRO, cancelConfirmText, flowStateFromLastOutbound } from "@/server/agenda/intents";
import { OPT_OUT_FAREWELL_TEXT } from "@/server/ai/opt-out";

const booking = { serviceName: "Servicio A", label: "jue 8 oct, 16:00", professionalName: "ELENA" };

describe("textos por defecto", () => {
  it("coinciden con los que ya usaba el sistema", () => {
    expect(messageTemplate({}, "farewell")).toBe(OPT_OUT_FAREWELL_TEXT);
    expect(messageTemplate({}, "reschedule_intro")).toBe(RESCHEDULE_INTRO);
    expect(cancelConfirmText(booking).startsWith(CANCEL_CONFIRM_PREFIX)).toBe(true);
    expect(cancelConfirmText(booking)).toBe(
      "Entiendo. ¿Confirmas que quieres cancelar tu cita de Servicio A del jue 8 oct, 16:00 con ELENA? Responde «sí» para cancelarla, o dime si prefieres moverla a otro horario."
    );
  });

  it("cada texto por defecto es reconocible", () => {
    for (const m of FIXED_MESSAGES) expect(validateRecognizable(m.id, m.default), m.id).toBeNull();
  });
});

describe("texto del negocio", () => {
  it("vacío o con solo espacios usa el de siempre", () => {
    expect(messageTemplate({ farewell: "   " }, "farewell")).toBe(OPT_OUT_FAREWELL_TEXT);
  });

  it("rellena variables y nunca deja una llave a la vista", () => {
    expect(renderMessage("Tu cita {cita} sigue. {otra}", { cita: "de hoy" })).toBe("Tu cita de hoy sigue.");
    expect(fixedMessage({ cancel_kept: "Sigue ({cita})" }, "cancel_kept", { cita: "jue 8" })).toBe("Sigue (jue 8)");
  });

  it("sin servicio ni persona la cita se lee bien", () => {
    const t = cancelConfirmText({ serviceName: null, label: "jue 8 oct, 16:00", professionalName: null });
    expect(t).toContain("tu cita del jue 8 oct, 16:00?");
  });

  it("lo guardado inválido se ignora", () => {
    expect(parseFixedMessages({ farewell: 5 })).toEqual({});
    expect(parseFixedMessages(null)).toEqual({});
  });
});

describe("el flujo reconoce los textos del negocio", () => {
  const custom = "¿Seguro que deseas cancelar tu cita {cita}? Responde sí para confirmar.";
  it("confirmación personalizada", () => {
    const sent = cancelConfirmText(booking, custom);
    expect(flowStateFromLastOutbound(sent, { cancelConfirmTemplate: custom })).toBe("cancel_confirm");
    expect(flowStateFromLastOutbound("Gracias por escribirnos", { cancelConfirmTemplate: custom })).toBeNull();
  });
  it("intro personalizada", () => {
    expect(flowStateFromLastOutbound("Estos son los horarios para cambiar tu cita:\n📅 mañana", { rescheduleIntro: "Estos son los horarios para cambiar tu cita:" })).toBe(
      "reschedule_choice"
    );
  });
  it("sigue reconociendo los textos de siempre", () => {
    expect(flowStateFromLastOutbound(cancelConfirmText(booking), { cancelConfirmTemplate: custom })).toBe("cancel_confirm");
  });
  it("exige una frase fija al inicio para poder reconocerlo", () => {
    expect(validateRecognizable("cancel_confirm", "{cita}, ¿confirmas?")).not.toBeNull();
    expect(validateRecognizable("cancel_confirm", custom)).toBeNull();
    expect(validateRecognizable("farewell", "{x}")).toBeNull();
  });
});

describe("adjuntos de los mensajes del sistema", () => {
  it("guarda solo ids conocidos con adjuntos válidos; lo demás se ignora", () => {
    const parsed = parseFixedAttachments({
      farewell: [{ type: "link", url: "https://example.com" }],
      retirado: [{ type: "link", url: "https://example.com" }],
      cancel_kept: "esto no es una lista",
      payment_link_intro: [
        { type: "file", assetId: "cmf-abc123", mime: "image/png", name: "como-pagar.png" },
        { type: "nada" },
      ],
    });
    expect(Object.keys(parsed).sort()).toEqual(["farewell", "payment_link_intro"]);
    expect(fixedAttachmentsOf(parsed, "payment_link_intro")).toEqual([
      { type: "file", assetId: "cmf-abc123", mime: "image/png", name: "como-pagar.png" },
    ]);
    expect(fixedAttachmentsOf(parsed, "cancel_kept")).toEqual([]);
  });

  it("nulo, basura o una lista vacía = sin adjuntos", () => {
    expect(parseFixedAttachments(null)).toEqual({});
    expect(parseFixedAttachments("x")).toEqual({});
    expect(parseFixedAttachments([{ type: "link", url: "https://a.mx" }])).toEqual({});
    expect(parseFixedAttachments({ farewell: [] })).toEqual({});
  });

  it("las líneas de los adjuntos van DEBAJO del texto: el inicio no cambia y el flujo lo sigue reconociendo", () => {
    const text = cancelConfirmText(booking);
    expect(withExtraLines(text, [])).toBe(text);
    const out = withExtraLines(text, ["Mapa: https://maps.app/x", "📦 Limpieza — $500"]);
    expect(out.startsWith(CANCEL_CONFIRM_PREFIX)).toBe(true);
    expect(out).toBe(`${text}\n\nMapa: https://maps.app/x\n\n📦 Limpieza — $500`);
    expect(flowStateFromLastOutbound(out)).toBe("cancel_confirm");
  });
});
