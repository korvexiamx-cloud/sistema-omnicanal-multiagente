import { describe, expect, it } from "vitest";
import { normalizeChatBody, TEAM_CHAT_MAX_LEN } from "@/lib/team-chat";

describe("normalizeChatBody", () => {
  it("recorta espacios y saltos de línea al borde", () => {
    expect(normalizeChatBody("  hola equipo \n\n")).toBe("hola equipo");
  });

  it("rechaza lo vacío o solo espacios", () => {
    expect(normalizeChatBody("")).toBeNull();
    expect(normalizeChatBody("  \n \t ")).toBeNull();
  });

  it("deja a lo más una línea en blanco seguida y normaliza CRLF", () => {
    expect(normalizeChatBody("uno\r\n\r\n\r\n\r\ndos")).toBe("uno\n\ndos");
  });

  it("conserva los saltos de línea simples y los emojis", () => {
    expect(normalizeChatBody("Listo 🎉\nsiguiente paso")).toBe("Listo 🎉\nsiguiente paso");
  });

  it("acota el largo", () => {
    expect(normalizeChatBody("a".repeat(TEAM_CHAT_MAX_LEN + 500))).toHaveLength(TEAM_CHAT_MAX_LEN);
  });
});
