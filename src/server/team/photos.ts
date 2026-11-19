import { and, eq, inArray, isNotNull } from "drizzle-orm";
import sharp from "sharp";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { ensureMemberProfiles } from "@/server/agenda/resources";

/**
 * Foto del MIEMBRO del equipo (la de su perfil: `agenda_professional.photo_url`).
 * Es independiente de la bandera AGENDA: la foto sirve para la tarjeta de
 * usuario, la Bandeja y el chat de equipo aunque la instancia no tenga agenda.
 * Se guarda como data-URL JPEG de 256×256 (≈15 KB), igual que siempre, para no
 * romper a quien ya la lee; el recorte y el tipo se validan AQUÍ, no en el cliente.
 */

const MEMBER_PHOTO_MAX_BYTES = 2 * 1024 * 1024;
const SIZE = 256;
const MAX_INPUT_PIXELS = 25_000_000;

export class MemberPhotoError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

/** Bytes de una imagen (JPG/PNG/WebP) → data-URL JPEG cuadrado de 256 px. Lanza `MemberPhotoError`. */
export async function processMemberPhoto(bytes: Buffer): Promise<string> {
  if (bytes.byteLength === 0) throw new MemberPhotoError(422, "No llegó ningún archivo.");
  if (bytes.byteLength > MEMBER_PHOTO_MAX_BYTES) throw new MemberPhotoError(413, "La imagen pesa más de 2 MB.");
  try {
    const meta = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
    if (!meta.format || !["jpeg", "png", "webp"].includes(meta.format)) {
      throw new MemberPhotoError(422, "Sube una imagen JPG, PNG o WebP.");
    }
    const out = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" })
      .rotate()
      .resize(SIZE, SIZE, { fit: "cover", position: "attention" })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 84 })
      .toBuffer();
    return `data:image/jpeg;base64,${out.toString("base64")}`;
  } catch (err) {
    if (err instanceof MemberPhotoError) throw err;
    throw new MemberPhotoError(422, "El archivo no es una imagen válida.");
  }
}

/** La foto de UNA persona (o null). El menú solo necesita la propia: no cargar la de todo el equipo en cada página. */
export async function getMemberPhoto(organizationId: string, userId: string): Promise<string | null> {
  const rows = await getDb()
    .select({ photoUrl: schema.agendaProfessional.photoUrl })
    .from(schema.agendaProfessional)
    .where(scoped(schema.agendaProfessional.organizationId, organizationId, eq(schema.agendaProfessional.userId, userId)))
    .limit(1);
  return rows[0]?.photoUrl ?? null;
}

/** Las fotos de ESTAS personas (userId → foto). Para listas con pocos autores (chat), en vez de cargar todas. */
export async function getMemberPhotosFor(organizationId: string, userIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (userIds.length === 0) return out;
  const rows = await getDb()
    .select({ userId: schema.agendaProfessional.userId, photoUrl: schema.agendaProfessional.photoUrl })
    .from(schema.agendaProfessional)
    .where(scoped(schema.agendaProfessional.organizationId, organizationId, inArray(schema.agendaProfessional.userId, userIds), isNotNull(schema.agendaProfessional.photoUrl)));
  for (const r of rows) if (r.userId && r.photoUrl) out.set(r.userId, r.photoUrl);
  return out;
}

/** userId → foto, solo de quienes tienen una. */
export async function getMemberPhotoMap(organizationId: string): Promise<Map<string, string>> {
  const rows = await getDb()
    .select({ userId: schema.agendaProfessional.userId, photoUrl: schema.agendaProfessional.photoUrl })
    .from(schema.agendaProfessional)
    .where(scoped(schema.agendaProfessional.organizationId, organizationId, isNotNull(schema.agendaProfessional.photoUrl)));
  const out = new Map<string, string>();
  for (const r of rows) if (r.userId && r.photoUrl) out.set(r.userId, r.photoUrl);
  return out;
}

export async function isMemberOf(organizationId: string, userId: string): Promise<boolean> {
  const rows = await getDb()
    .select({ id: schema.member.id })
    .from(schema.member)
    .where(and(eq(schema.member.organizationId, organizationId), eq(schema.member.userId, userId)))
    .limit(1);
  return rows.length > 0;
}

/** Pone o quita la foto de un miembro (crea su perfil si aún no lo tiene). false = no es de esta organización. */
export async function setMemberPhoto(organizationId: string, userId: string, photoUrl: string | null): Promise<boolean> {
  if (!(await isMemberOf(organizationId, userId))) return false;
  await ensureMemberProfiles(organizationId);
  await getDb()
    .update(schema.agendaProfessional)
    .set({ photoUrl })
    .where(scoped(schema.agendaProfessional.organizationId, organizationId, eq(schema.agendaProfessional.userId, userId)));
  return true;
}
