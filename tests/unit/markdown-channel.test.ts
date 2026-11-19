import { describe, expect, it } from "vitest";
import { normalizeMarkdownForChannel } from "@/server/inbox/send";

/**
 * El modelo escribe `**negrita**` (markdown GitHub) pero solo WhatsApp
 * entiende marcado, y ahí con UN asterisco (`*negrita*`), no dos — el
 * cliente veía los asteriscos dobles literales en la ficha del catálogo.
 */
describe("normalizeMarkdownForChannel", () => {
  it("WhatsApp: ** se convierte a un solo asterisco", () => {
    expect(normalizeMarkdownForChannel("**Precio:** $100", "whatsapp")).toBe(
      "*Precio:* $100"
    );
  });

  it("Telegram/Instagram/Messenger: ** se elimina, queda texto plano", () => {
    expect(normalizeMarkdownForChannel("**Precio:** $100", "telegram")).toBe(
      "Precio: $100"
    );
    expect(normalizeMarkdownForChannel("**Precio:** $100", "instagram")).toBe(
      "Precio: $100"
    );
    expect(normalizeMarkdownForChannel("**Precio:** $100", "messenger")).toBe(
      "Precio: $100"
    );
  });

  it("texto sin marcado no se toca", () => {
    expect(normalizeMarkdownForChannel("Hola, ¿cómo estás?", "whatsapp")).toBe(
      "Hola, ¿cómo estás?"
    );
  });
});
