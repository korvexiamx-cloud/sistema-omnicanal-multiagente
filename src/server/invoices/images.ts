import { stat } from "node:fs/promises";
import sharp from "sharp";
import { nanoid } from "nanoid";
import { MAX_INVOICE_IMAGES } from "@/lib/invoice";
import type { InvoiceImageRow } from "@/lib/db/schema";
import { mediaFilePath, readMediaFile, saveMediaFile } from "@/server/whatsapp/media";

/**
 * Fotos de un documento del Facturador (cotización, recibo o factura). Se guardan en MEDIA_DIR de la organización como
 * JPEG reducido (lo mismo en pantalla que en el PDF), con un id que empieza con `invoice-img-`. El tipo sale de lo que
 * sharp logra decodificar, no del nombre ni del tipo que diga el navegador.
 */

const INVOICE_IMAGE_PREFIX = "invoice-img-";
/** Cuerpo máximo que se acepta al subir (antes de reducir). */
const INVOICE_IMAGE_MAX_BYTES = 6 * 1024 * 1024;
const MAX_SIDE = 1400;

export class InvoiceImageError extends Error {}

export const isInvoiceImageId = (id: string): boolean => /^invoice-img-[A-Za-z0-9_-]{6,64}$/.test(id);

/** Una imagen cualquiera (PNG, JPG, WebP, GIF…) → JPEG de a lo más 1400 px por lado, sobre fondo blanco. */
export async function toDocumentJpeg(
  data: Buffer,
  maxSide = MAX_SIDE
): Promise<{ data: Buffer; width: number; height: number }> {
  try {
    const out = await sharp(data, { failOn: "error", limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width: maxSide, height: maxSide, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .toColourspace("srgb")
      .jpeg({ quality: 84 })
      .toBuffer({ resolveWithObject: true });
    return { data: out.data, width: out.info.width, height: out.info.height };
  } catch {
    throw new InvoiceImageError("No se pudo leer la imagen. Sube un JPG, PNG o WebP.");
  }
}

/** Guarda la foto y devuelve su id. Lanza `InvoiceImageError` si no es una imagen válida. */
export async function saveInvoiceImage(organizationId: string, data: Buffer): Promise<InvoiceImageRow> {
  if (data.byteLength === 0) throw new InvoiceImageError("Elige una imagen.");
  if (data.byteLength > INVOICE_IMAGE_MAX_BYTES) throw new InvoiceImageError("La imagen pesa más de 6 MB.");
  const jpeg = await toDocumentJpeg(data);
  const assetId = `${INVOICE_IMAGE_PREFIX}${nanoid(14)}`;
  await saveMediaFile(organizationId, assetId, jpeg.data);
  return { assetId, mime: "image/jpeg" };
}

export async function readInvoiceImage(organizationId: string, assetId: string): Promise<Buffer | null> {
  if (!isInvoiceImageId(assetId)) return null;
  try {
    return await readMediaFile(organizationId, assetId);
  } catch {
    return null;
  }
}

/** De los ids que llegan al crear un documento, los válidos y que existen en la carpeta de la organización. */
export async function existingInvoiceImages(organizationId: string, ids: string[]): Promise<InvoiceImageRow[]> {
  const out: InvoiceImageRow[] = [];
  for (const id of [...new Set(ids)].slice(0, MAX_INVOICE_IMAGES)) {
    if (!isInvoiceImageId(id)) continue;
    try {
      await stat(mediaFilePath(organizationId, id));
      out.push({ assetId: id, mime: "image/jpeg" });
    } catch {
      // un id inventado o ya borrado simplemente no entra
    }
  }
  return out;
}
