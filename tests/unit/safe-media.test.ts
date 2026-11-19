import { describe, expect, it } from "vitest";
import { isInlineSafeMime, safeMediaHeaders } from "@/lib/safe-media";

describe("adjuntos entrantes: qué se muestra en línea", () => {
  it("imágenes, audio, video y PDF van en línea", () => {
    for (const m of ["image/jpeg", "image/png", "image/webp", "audio/ogg; codecs=opus", "audio/mpeg", "video/mp4", "application/pdf"]) {
      expect(isInlineSafeMime(m), m).toBe(true);
    }
  });

  it("HTML, SVG, JS, XML y tipos raros NO", () => {
    for (const m of ["text/html", "image/svg+xml", "application/javascript", "text/xml", "application/xhtml+xml", "text/html; charset=utf-8", "", null, undefined]) {
      expect(isInlineSafeMime(m as string | null | undefined), String(m)).toBe(false);
    }
  });

  it("un .html declarado como imagen no cambia nada: el tipo declarado es lo que se valida, pero siempre con nosniff y sandbox", () => {
    const h = safeMediaHeaders("image/png", "a.png");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["content-security-policy"]).toContain("sandbox");
    expect(h["content-disposition"]).toBe('inline; filename="a.png"');
  });

  it("un tipo no seguro se descarga como binario opaco, nunca inline", () => {
    const h = safeMediaHeaders("text/html", "malo<script>.html");
    expect(h["content-type"]).toBe("application/octet-stream");
    expect(h["content-disposition"]).toMatch(/^attachment; filename="malo_script_\.html"$/);
  });

  it("sin nombre de archivo, igual se descarga si no es seguro", () => {
    expect(safeMediaHeaders("image/svg+xml")["content-disposition"]).toBe("attachment");
  });
});
