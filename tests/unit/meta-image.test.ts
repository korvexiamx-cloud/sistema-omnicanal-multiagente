import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { toMetaJpeg } from "@/server/inbox/meta-image";

describe("toMetaJpeg", () => {
  it("convierte un PNG con transparencia a JPEG y renombra el archivo", async () => {
    const png = await sharp({
      create: { width: 3000, height: 1500, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0.5 } },
    })
      .png()
      .toBuffer();
    const out = await toMetaJpeg({ data: png, mimeType: "image/png", fileName: "captura.png" });
    expect(out.mimeType).toBe("image/jpeg");
    expect(out.fileName).toBe("captura.jpg");
    const meta = await sharp(out.data).metadata();
    expect(meta.format).toBe("jpeg");
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBeLessThanOrEqual(2048);
  });

  it("si no es una imagen legible devuelve el original sin lanzar", async () => {
    const file = { data: Buffer.from("no soy una imagen"), mimeType: "image/png", fileName: "x.png" };
    const out = await toMetaJpeg(file);
    expect(out).toBe(file);
  });
});
