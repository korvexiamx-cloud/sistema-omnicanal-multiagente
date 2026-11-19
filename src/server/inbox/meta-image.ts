import sharp from "sharp";

/**
 * Instagram y Messenger descargan la imagen desde una URL pública y rechazan
 * con «(#100) Upload failed» lo que no les gusta (capturas PNG pesadas, WebP,
 * transparencias…). Antes de publicarla se normaliza a JPEG: fondo blanco bajo
 * la transparencia, orientación aplicada y lado mayor ≤ 2048 px.
 *
 * Si la imagen no se puede leer, se devuelve tal cual: el envío no debe
 * fallar por un intento de optimizar.
 */

const MAX_SIDE = 2048;
const MAX_INPUT_PIXELS = 50_000_000;

type MediaFile = { data: Buffer; mimeType: string; fileName?: string };

export async function toMetaJpeg(file: MediaFile): Promise<MediaFile> {
  try {
    const data = await sharp(file.data, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" })
      .rotate()
      .resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer();
    return {
      data,
      mimeType: "image/jpeg",
      fileName: file.fileName ? file.fileName.replace(/\.\w+$/, "") + ".jpg" : undefined,
    };
  } catch (err) {
    console.warn("[media] no se pudo convertir la imagen a JPEG; se envía el original:", err instanceof Error ? err.message : err);
    return file;
  }
}
