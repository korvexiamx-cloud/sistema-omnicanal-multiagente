import { describe, expect, it } from "vitest";
import { COMMENT_PRIVATE_TEXT, COMMENT_THANKS_TEXT, fixedCommentReply } from "@/server/comments/fixed-reply";

describe("fixedCommentReply", () => {
  it.each(["Precio?", "¿Cuánto cuesta?", "info por favor", "Me interesa", "¿Tienen disponibilidad?", "a cuánto el ramo", "Informes"])(
    "pide precio/informes → por privado: %s",
    (t) => expect(fixedCommentReply(t)).toBe(COMMENT_PRIVATE_TEXT)
  );
  it.each(["Gracias!", "Excelente trabajo", "Qué hermoso ❤️", "Felicidades 🎉", "❤️❤️", "🔥🔥🔥", "jajaja"])(
    "agradecimiento / reacción → gracias: %s",
    (t) => expect(fixedCommentReply(t)).toBe(COMMENT_THANKS_TEXT)
  );
  it.each([
    "Pésimo servicio, nunca llegó mi pedido",
    "Es una estafa",
    "No responden los mensajes, quiero mi reembolso",
    "¿Dónde están ubicados?",
    "¿Hacen envíos a Tijuana?, gracias",
    "Gracias pero me llegó mal",
    "Vean este link https://x.com",
    "",
    "Un comentario muy largo que no es una petición simple ".repeat(4),
  ])("lo demás va al modelo: %s", (t) => {
    const r = fixedCommentReply(t);
    // «¿Hacen envíos…?» menciona envíos: es una pregunta de informes y va por privado; el resto debe ser null.
    if (t.includes("envíos")) expect(r).toBe(COMMENT_PRIVATE_TEXT);
    else expect(r).toBeNull();
  });
  it("sin emojis si el negocio no los usa", () => {
    expect(fixedCommentReply("Gracias", { useEmojis: false })).toBe("¡Gracias por tu comentario!");
    expect(fixedCommentReply("precio", { useEmojis: false })).toBe("¡Hola! Te escribimos por privado con la información");
  });
});
