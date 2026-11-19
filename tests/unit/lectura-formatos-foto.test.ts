import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { understandFile } from "@/server/documents/understand";
import { textPng } from "./helpers/file-fixtures";

const LINES = ["COMPROBANTE DE TRANSFERENCIA", "Monto: $1,250.00 MXN", "Fecha: 12/10/2026", "Folio: 884412"];

describe("fotos en todos los formatos de mensajería", () => {
  const base = textPng(LINES, { width: 900, height: 420, size: 40 });
  const makers: Record<string, () => Promise<Buffer>> = {
    jpg: () => sharp(base).jpeg({ quality: 85 }).toBuffer(),
    png: async () => base,
    webp: () => sharp(base).webp().toBuffer(),
    gif: () => sharp(base).gif().toBuffer(),
    tiff: () => sharp(base).tiff().toBuffer(),
    avif: () => sharp(base).avif().toBuffer(),
    heic_av1: () => sharp(base).heif({ compression: "av1" }).toBuffer(),
    bmp: async () => {
      const { data, info: i } = await sharp(base).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const info = { width: i.width as number, height: i.height as number };
      const stride = Math.ceil((info.width * 24) / 32) * 4;
      const out = Buffer.alloc(54 + stride * info.height);
      out.write("BM");
      out.writeUInt32LE(out.length, 2);
      out.writeUInt32LE(54, 10);
      out.writeUInt32LE(40, 14);
      out.writeInt32LE(info.width, 18);
      out.writeInt32LE(info.height, 22);
      out.writeUInt16LE(1, 26);
      out.writeUInt16LE(24, 28);
      for (let y = 0; y < info.height; y++)
        for (let x = 0; x < info.width; x++) {
          const s = (y * info.width + x) * 4;
          const o = 54 + (info.height - 1 - y) * stride + x * 3;
          out[o] = data[s + 2] ?? 0;
          out[o + 1] = data[s + 1] ?? 0;
          out[o + 2] = data[s] ?? 0;
        }
      return out;
    },
    jpg_exif_rotado: () => sharp(base).rotate(90).withMetadata({ orientation: 6 }).jpeg().toBuffer(),
    jpg_grande_12mp: () => sharp(base).resize(4000, 3000, { fit: "contain", background: "#fff" }).jpeg().toBuffer(),
    jpg_chica_whatsapp: () => sharp(base).resize(320).jpeg({ quality: 60 }).toBuffer(),
  };
  for (const [name, make] of Object.entries(makers)) {
    it(name, async () => {
      const r = await understandFile(await make(), `foto.${name}`);
      console.log(name, r.status, JSON.stringify((r as { text?: string }).text ?? r.summary).slice(0, 110));
      expect(r.status).toBe("ok");
    }, 60_000);
  }
});

import { looksReadable } from "@/lib/doc-insight";
describe("ruido del OCR en fotos sin texto", () => {
  it("garabatos de una selfie no son texto", () => {
    expect(looksReadable("(a LN\nN NS al |", 46)).toBe(false);
    expect(looksReadable("Total pagado $99.00", 80)).toBe(true);
    expect(looksReadable("Folio 884412 aprobado", 70)).toBe(true);
  });
});
