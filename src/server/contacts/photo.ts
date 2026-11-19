import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { getDb, schema } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { scoped } from "@/lib/db/tenant";
import { PHOTO_REFRESH_MS, PHOTO_RETRY_MS } from "@/lib/contact-photo";
import { publish } from "@/server/events/bus";

/**
 * Fotos de contacto. Las URLs que entregan Meta y Telegram caducan, así que la
 * imagen se DESCARGA, se reduce a ~128 px (webp) y se guarda en el volumen
 * propio (`MEDIA_DIR/<org>/contacts/<contactId>.webp`, constitución II: sin
 * S3/R2). Todo fallo es silencioso: el contacto se queda con sus iniciales.
 */

const SIZE = 128;
/** Tope de píxeles de entrada: una «bomba» de descompresión no tumba el proceso. */
const MAX_INPUT_PIXELS = 25_000_000;

function photoFile(organizationId: string, contactId: string): string {
  return path.join(getEnv().MEDIA_DIR, organizationId, "contacts", `${contactId}.webp`);
}

/** Cualquier imagen válida → webp cuadrado de 128 px. Lanza si no es una imagen. */
export async function toAvatarWebp(input: Buffer): Promise<Buffer> {
  return sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" })
    .rotate()
    .resize(SIZE, SIZE, { fit: "cover", position: "attention" })
    .webp({ quality: 80 })
    .toBuffer();
}

async function store(
  organizationId: string,
  contactId: string,
  webp: Buffer,
  manual: boolean
): Promise<void> {
  const file = photoFile(organizationId, contactId);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, webp);
  const now = new Date();
  await getDb()
    .update(schema.contact)
    .set({
      photoPath: path.basename(file),
      photoUpdatedAt: now,
      photoCheckedAt: now,
      photoManual: manual,
    })
    .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)));
  publish(organizationId, { type: "conversation.updated", data: { conversation: { id: null } } });
}

export async function readPhoto(organizationId: string, contactId: string): Promise<Buffer | null> {
  try {
    return await readFile(photoFile(organizationId, contactId));
  } catch {
    return null;
  }
}

type ContactRow = typeof schema.contact.$inferSelect;

/**
 * Refresca la foto desde el canal si toca: máximo una vez cada 7 días por
 * contacto (cuenta el INTENTO, no el éxito: un perfil sin foto o un error no
 * se reintentan en cada mensaje), y jamás pisa una foto subida a mano.
 * `fetchPhoto` devuelve los bytes ya descargados o null; no lanza hacia fuera.
 */
export async function refreshChannelPhoto(
  contact: Pick<ContactRow, "id" | "organizationId" | "photoManual" | "photoCheckedAt"> & { photoPath?: string | null },
  fetchPhoto: () => Promise<Buffer | null>
): Promise<void> {
  try {
    if (contact.photoManual) return;
    // Con foto, se refresca cada 7 días; sin foto (el canal no la dio, p. ej. permiso pendiente) se reintenta cada hora.
    const every = contact.photoPath ? PHOTO_REFRESH_MS : PHOTO_RETRY_MS;
    if (contact.photoCheckedAt && Date.now() - contact.photoCheckedAt.getTime() < every) {
      return;
    }
    // Se marca el intento ANTES de salir a la red: dos mensajes seguidos no disparan dos descargas.
    const claimed = await getDb()
      .update(schema.contact)
      .set({ photoCheckedAt: new Date() })
      .where(and(eq(schema.contact.id, contact.id), eq(schema.contact.photoManual, false)))
      .returning({ id: schema.contact.id });
    if (!claimed[0]) return;
    const raw = await fetchPhoto();
    if (!raw) return;
    await store(contact.organizationId, contact.id, await toAvatarWebp(raw), false);
  } catch (err) {
    console.warn(`[foto] no se pudo actualizar la foto del contacto ${contact.id}:`, err);
  }
}

/**
 * Guarda la foto que entregó el canal, YA (sin esperar los 7 días de `refreshChannelPhoto`): lo usa el botón «Actualizar
 * nombre y foto». Jamás pisa una foto subida a mano. Devuelve true si se guardó.
 */
export async function setChannelPhoto(organizationId: string, contactId: string, raw: Buffer): Promise<boolean> {
  try {
    const row = (
      await getDb()
        .select({ photoManual: schema.contact.photoManual })
        .from(schema.contact)
        .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)))
        .limit(1)
    )[0];
    if (!row || row.photoManual) return false;
    await store(organizationId, contactId, await toAvatarWebp(raw), false);
    return true;
  } catch (err) {
    console.warn(`[foto] no se pudo guardar la foto del contacto ${contactId}:`, err);
    return false;
  }
}
