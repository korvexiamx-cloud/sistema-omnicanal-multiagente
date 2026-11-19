import { describe, expect, it } from "vitest";
import {
  MAX_BODY_CHARS,
  cleanBody,
  decodeThreadRef,
  dedupKey,
  encodeThreadRef,
  inboundText,
  isAutomated,
  isCourtesyOnly,
  isValidAddress,
  nextReferences,
  normalizeAddress,
  replySubject,
  stripQuotedReply,
} from "@/server/email/parse";
import { capabilitiesFor } from "@/server/channels/capabilities";
import { channelMark } from "@/components/channel-badge";
import { CHANNEL_LABEL, isChannel } from "@/lib/channels";

const headers = (h: Record<string, string>) => ({ get: (n: string) => h[n.toLowerCase()] });

describe("canal de correo: direcciones", () => {
  it("normaliza a minúsculas y sin espacios", () => {
    expect(normalizeAddress("  Ana.Perez@Empresa.MX ")).toBe("ana.perez@empresa.mx");
  });
  it("valida direcciones", () => {
    expect(isValidAddress("ana@empresa.mx")).toBe(true);
    expect(isValidAddress("ana@empresa")).toBe(false);
    expect(isValidAddress("ana empresa@x.com")).toBe(false);
    expect(isValidAddress("")).toBe(false);
  });
});

describe("canal de correo: cuerpo", () => {
  it("corta la cita en español e inglés", () => {
    expect(stripQuotedReply("Gracias, va.\n\nEl lun, 5 oct 2026 a las 10:00, Ventas <v@x.com> escribió:\n> hola\n> que tal")).toBe("Gracias, va.");
    expect(stripQuotedReply("Sounds good\n\nOn Mon, Oct 5, 2026 at 10:00 AM Sales <s@x.com> wrote:\n> hi")).toBe("Sounds good");
    expect(stripQuotedReply("ok\n\n-----Original Message-----\nFrom: a\nSent: b")).toBe("ok");
  });
  it("corta un bloque final de líneas con >", () => {
    expect(stripQuotedReply("Respuesta corta\n> cita 1\n> cita 2")).toBe("Respuesta corta");
  });
  it("si solo hay cita, conserva el original", () => {
    expect(stripQuotedReply("> solo cita")).toBe("> solo cita");
  });
  it("no recorta un correo sin cita", () => {
    expect(stripQuotedReply("Hola, quiero informes\nde su servicio.")).toBe("Hola, quiero informes\nde su servicio.");
  });
  it("limita el largo y compacta saltos de línea", () => {
    const long = "a".repeat(MAX_BODY_CHARS + 500);
    expect(cleanBody(long).length).toBe(MAX_BODY_CHARS + 1);
    expect(cleanBody("a\n\n\n\n\nb")).toBe("a\n\nb");
  });
  it("el asunto va como primera línea", () => {
    expect(inboundText("Cotización", "Hola")).toBe("Asunto: Cotización\n\nHola");
    expect(inboundText("  ", "Hola")).toBe("Hola");
  });
});

describe("canal de correo: correo automático", () => {
  it("descarta respuestas automáticas, listas y rebotes", () => {
    expect(isAutomated({ from: "a@x.com", headers: headers({ "auto-submitted": "auto-replied" }) })).toBe(true);
    expect(isAutomated({ from: "a@x.com", headers: headers({ precedence: "bulk" }) })).toBe(true);
    expect(isAutomated({ from: "a@x.com", headers: headers({ "list-unsubscribe": "<mailto:x>" }) })).toBe(true);
    expect(isAutomated({ from: "MAILER-DAEMON@x.com", headers: headers({}) })).toBe(true);
    expect(isAutomated({ from: "no-reply@x.com", headers: headers({}) })).toBe(true);
  });
  it("deja pasar el correo de una persona", () => {
    expect(isAutomated({ from: "ana@x.com", headers: headers({}) })).toBe(false);
    expect(isAutomated({ from: "ana@x.com", headers: headers({ "auto-submitted": "no" }) })).toBe(false);
  });
});

describe("canal de correo: hilo", () => {
  it("ida y vuelta del hilo guardado", () => {
    const raw = encodeThreadRef({ subject: "Cotización", messageId: "<a@x>", references: ["<z@x>"] });
    expect(decodeThreadRef(raw)).toEqual({ subject: "Cotización", messageId: "<a@x>", references: ["<z@x>"] });
  });
  it("un hilo dañado o ausente no rompe nada", () => {
    expect(decodeThreadRef(null)).toBeNull();
    expect(decodeThreadRef("no es json")).toBeNull();
    expect(decodeThreadRef(JSON.stringify({ foo: 1 }))).toBeNull();
  });
  it("«Re:» una sola vez", () => {
    expect(replySubject("Cotización")).toBe("Re: Cotización");
    expect(replySubject("RE: Re : Cotización")).toBe("Re: Cotización");
    expect(replySubject("")).toBe("Re: (sin asunto)");
  });
  it("las referencias suman el Message-ID al que se responde", () => {
    expect(nextReferences({ subject: "", messageId: "<b@x>", references: ["<a@x>"] })).toEqual(["<a@x>", "<b@x>"]);
    expect(nextReferences(null)).toEqual([]);
  });
});

describe("canal de correo: dedup", () => {
  it("el mismo Message-ID da la misma llave aunque cambie el UID", () => {
    const a = dedupKey({ messageId: "<m1@x>", from: "a@x.com", date: null, subject: "s", uid: 1 });
    const b = dedupKey({ messageId: "<m1@x>", from: "a@x.com", date: null, subject: "s", uid: 99 });
    expect(a).toBe(b);
    expect(a.startsWith("mail_")).toBe(true);
  });
  it("sin Message-ID distingue por remitente, fecha y asunto", () => {
    const d = new Date("2026-10-05T10:00:00Z");
    const a = dedupKey({ messageId: null, from: "a@x.com", date: d, subject: "s", uid: 1 });
    const b = dedupKey({ messageId: null, from: "b@x.com", date: d, subject: "s", uid: 1 });
    expect(a).not.toBe(b);
  });
});

describe("canal de correo: registro del canal", () => {
  it("existe en el catálogo con nombre, capacidades y glifo", () => {
    expect(isChannel("email")).toBe(true);
    expect(CHANNEL_LABEL.email).toBe("Correo");
    expect(channelMark("email")).not.toBeNull();
    const caps = capabilitiesFor("email");
    expect(caps.windowMs).toBeNull();
    expect(caps.outboundMedia).toBe(false);
  });
});

describe("isCourtesyOnly", () => {
  it("detecta cortesía sola, con o sin asunto", () => {
    for (const t of ["Gracias", "Asunto: Re: Cotización\n\nMuchas gracias, saludos!", "ok", "Perfecto, gracias 👍", "Buen día, quedo pendiente"]) {
      expect(isCourtesyOnly(t)).toBe(true);
    }
  });
  it("no la confunde con una petición", () => {
    for (const t of ["Gracias, ¿y el precio?", "Gracias, mándame la cotización", "ok pero cambia la fecha", "Asunto: Hola\n\nQuiero información"]) {
      expect(isCourtesyOnly(t)).toBe(false);
    }
  });
});
