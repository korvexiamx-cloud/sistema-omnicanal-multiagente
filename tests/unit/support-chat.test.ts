import { describe, expect, it } from "vitest";
import { SUPPORT_STICKERS, isSupportSticker, supportPreview } from "@/lib/support-chat";

describe("stickers del chat de soporte", () => {
  it("solo acepta los de la lista", () => {
    for (const s of SUPPORT_STICKERS) expect(isSupportSticker(s)).toBe(true);
    expect(isSupportSticker("<script>")).toBe(false);
    expect(isSupportSticker("")).toBe(false);
  });
});

describe("supportPreview", () => {
  it("prefiere el texto, luego el sticker, luego el archivo", () => {
    expect(supportPreview("Hola", "👍", 1)).toBe("Hola");
    expect(supportPreview("  ", "👍", 1)).toBe("👍 Sticker");
    expect(supportPreview("", null, 2)).toBe("📎 Archivo adjunto");
    expect(supportPreview("", null, 0)).toBe("");
  });
});
