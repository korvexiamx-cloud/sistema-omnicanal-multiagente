import { describe, expect, it } from "vitest";
import {
  canReactOnChannel,
  isPositiveComment,
  pickMessageReaction,
  reactionEmoji,
  reactionsFor,
  shouldLikeComment,
} from "@/lib/reactions";

describe("pickMessageReaction", () => {
  it("apagado: nunca reacciona", () => {
    expect(pickMessageReaction("¡Muchas gracias!", "off")).toBeNull();
  });

  it("«gracias»: corazón a un agradecimiento corto", () => {
    expect(pickMessageReaction("Muchas gracias", "gracias")).toBe("❤️");
    expect(pickMessageReaction("Gracias!!", "gracias")).toBe("❤️");
  });

  it("«gracias»: pulgar a una confirmación o despedida", () => {
    expect(pickMessageReaction("Ok, perfecto", "gracias")).toBe("👍");
    expect(pickMessageReaction("Listo", "gracias")).toBe("👍");
  });

  it("«gracias»: no reacciona a una pregunta ni a una frase larga", () => {
    expect(pickMessageReaction("Gracias, ¿cuánto cuesta el servicio?", "gracias")).toBeNull();
    expect(pickMessageReaction("Hola, quisiera saber los horarios de atención para el sábado por la tarde", "gracias")).toBeNull();
  });

  it("solo emojis: corazón o pulgar según el emoji", () => {
    expect(pickMessageReaction("😍", "gracias")).toBe("❤️");
    expect(pickMessageReaction("👍", "gracias")).toBe("👍");
  });

  it("nunca reacciona alegre a una queja, ni en modo «todo»", () => {
    expect(pickMessageReaction("Esto es una estafa, quiero mi devolución", "todo")).toBeNull();
  });

  it("modo «todo»: pulgar por defecto, también a un adjunto sin texto", () => {
    expect(pickMessageReaction("Quiero una cotización", "todo")).toBe("👍");
    expect(pickMessageReaction(null, "todo")).toBe("👍");
    expect(pickMessageReaction(null, "gracias")).toBeNull();
  });
});

describe("comentarios de Facebook", () => {
  it("positivos: elogios y agradecimientos claros", () => {
    expect(isPositiveComment("Excelente servicio, gracias")).toBe(true);
    expect(isPositiveComment("❤️❤️")).toBe(true);
    expect(isPositiveComment("Me encanta!")).toBe(true);
  });

  it("positivos: no preguntas ni quejas", () => {
    expect(isPositiveComment("Gracias, ¿cuánto cuesta?")).toBe(false);
    expect(isPositiveComment("Pésimo servicio, nunca vuelvo")).toBe(false);
    expect(isPositiveComment("Precio?")).toBe(false);
  });

  it("modos", () => {
    expect(shouldLikeComment("Excelente", "off")).toBe(false);
    expect(shouldLikeComment("Excelente", "positivos")).toBe(true);
    expect(shouldLikeComment("¿Dónde están?", "positivos")).toBe(false);
    expect(shouldLikeComment("¿Dónde están?", "todos")).toBe(true);
    expect(shouldLikeComment("Es un fraude", "todos")).toBe(false);
  });
});

describe("canales y webhook", () => {
  it("solo Messenger e Instagram aceptan reacciones a mensajes", () => {
    expect(canReactOnChannel("messenger")).toBe(true);
    expect(canReactOnChannel("instagram")).toBe(true);
    expect(canReactOnChannel("whatsapp")).toBe(false);
    expect(reactionsFor("instagram")).toEqual(["❤️"]);
    expect(reactionsFor("whatsapp")).toEqual([]);
  });

  it("reactionEmoji: react con emoji, por nombre, y unreact", () => {
    expect(reactionEmoji({ action: "react", emoji: "😂", reaction: "smile" })).toBe("😂");
    expect(reactionEmoji({ action: "react", reaction: "love" })).toBe("❤️");
    expect(reactionEmoji({ action: "react", reaction: "other" })).toBe("👍");
    expect(reactionEmoji({ action: "unreact", reaction: "love" })).toBeNull();
  });
});
