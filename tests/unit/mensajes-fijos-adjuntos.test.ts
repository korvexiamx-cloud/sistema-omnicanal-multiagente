import { describe, expect, it } from "vitest";
import { attachmentsForReply } from "@/server/ai/attachment-delivery";
import { greetingAttachments, greetingFromProfile } from "@/server/ai/greeting";

const img = { type: "link", url: "https://a.mx/foto" } as const;
const saludo = {
  id: "cm_1",
  title: "Saludo de bienvenida",
  text: "¡Hola! Soy Zoé, asesora virtual del operador. Te explico cómo funciona.",
  attachments: [img],
};

describe("mensajes fijos con adjuntos", () => {
  it("el saludo fijo entrega sus adjuntos junto con el texto", () => {
    const profile = { customMessages: [saludo] };
    expect(greetingFromProfile(profile)).toBe(saludo.text);
    expect(greetingAttachments(profile)).toEqual([img]);
  });

  it("sin saludo propio no hay adjuntos de saludo", () => {
    expect(greetingAttachments({ customMessages: [{ ...saludo, title: "Ubicación" }] })).toEqual([]);
    expect(greetingAttachments({ customMessages: undefined })).toEqual([]);
  });

  it("una respuesta que copia el mensaje fijo lleva sus adjuntos aunque el modelo no cite el id", () => {
    const got = attachmentsForReply(`${saludo.text}\n\n¿A qué te dedicas?`, [], { kb: [], customMessages: [saludo] });
    expect(got).toEqual([img]);
  });

  it("citado Y copiado no duplica el adjunto", () => {
    const got = attachmentsForReply(saludo.text, ["cm_1"], { kb: [], customMessages: [saludo] });
    expect(got).toEqual([img]);
  });

  it("una respuesta distinta no arrastra adjuntos ajenos", () => {
    expect(attachmentsForReply("Claro, con gusto te ayudo.", [], { kb: [], customMessages: [saludo] })).toEqual([]);
  });
});
