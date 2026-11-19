import { describe, expect, it } from "vitest";
import { sniffImageMime } from "@/lib/image";

describe("sniffImageMime", () => {
  it("reconoce PNG por su firma de bytes", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    expect(sniffImageMime(png)).toBe("image/png");
  });

  it("reconoce JPEG por su firma de bytes", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0, 0]);
    expect(sniffImageMime(jpeg)).toBe("image/jpeg");
  });

  it("reconoce WEBP (RIFF....WEBP)", () => {
    const bytes = new Uint8Array(16);
    "RIFF".split("").forEach((c, i) => (bytes[i] = c.charCodeAt(0)));
    "WEBP".split("").forEach((c, i) => (bytes[8 + i] = c.charCodeAt(0)));
    expect(sniffImageMime(bytes)).toBe("image/webp");
  });

  it("un archivo que no es imagen (p. ej. HTML disfrazado) no cuela", () => {
    const html = new TextEncoder().encode("<html><body>hola</body></html>");
    expect(sniffImageMime(html)).toBeNull();
  });

  it("rechaza SVG e ICO — no son formatos de foto de producto", () => {
    const svg = new TextEncoder().encode("<svg xmlns='...'></svg>");
    expect(sniffImageMime(svg)).toBeNull();
  });
});
