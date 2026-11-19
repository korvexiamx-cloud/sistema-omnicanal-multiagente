import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { eq, inArray } from "drizzle-orm";
import sharp from "sharp";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { getEnv } from "@/lib/env";
import {
  GALLERY_MAX,
  PROFILE_FIELDS,
  parseProProfileConfig,
  proProfileConfigSchema,
  type GalleryImage,
  type MemberProfileDto,
  type ProProfileConfig,
  type ProfileField,
  type ProfileLink,
  type ProfilePatch,
} from "@/lib/pro-profile";
import { ensureMemberProfiles } from "@/server/agenda/resources";
import { syncLinkedServiceSafe } from "@/server/catalog/team";
import { isMemberOf } from "@/server/team/photos";

/**
 * Perfil profesional completo del miembro (022). Vive en `agenda_professional`
 * (una fila por miembro) pero NO depende de la bandera AGENDA. Las fotos de la
 * galería son archivos webp en `MEDIA_DIR/<org>/team/<profesionalId>/`
 * (constitución II: sin almacenamiento externo), reducidas con sharp.
 */

const GALLERY_MAX_BYTES = 3 * 1024 * 1024;
const GALLERY_SIDE = 1024;
const MAX_INPUT_PIXELS = 25_000_000;

export class ProfileError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

/* ------------------------- configuración del negocio ------------------------- */

export async function getProProfileConfig(organizationId: string): Promise<ProProfileConfig> {
  const rows = await getDb()
    .select({ c: schema.organization.proProfileConfig })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  return parseProProfileConfig(rows[0]?.c);
}

export async function setProProfileConfig(organizationId: string, raw: unknown): Promise<ProProfileConfig> {
  const parsed = proProfileConfigSchema.parse(raw);
  await getDb()
    .update(schema.organization)
    .set({ proProfileConfig: parsed })
    .where(eq(schema.organization.id, organizationId));
  return parsed;
}

/* ------------------------------ lectura ------------------------------ */

type Row = typeof schema.agendaProfessional.$inferSelect;

function strArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}
function linkArray(v: unknown): ProfileLink[] {
  if (!Array.isArray(v)) return [];
  return v.filter(
    (x): x is ProfileLink => !!x && typeof x.label === "string" && typeof x.url === "string"
  );
}
function galleryArray(v: unknown): GalleryImage[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is GalleryImage => !!x && typeof x.id === "string" && typeof x.path === "string");
}

export function toDto(r: Row): MemberProfileDto {
  const hidden = new Set<string>(PROFILE_FIELDS);
  return {
    id: r.id,
    userId: r.userId ?? "",
    name: r.name,
    photoUrl: r.photoUrl,
    publicName: r.publicName,
    title: r.title,
    specialty: r.specialty,
    yearsExperience: r.yearsExperience,
    credentials: r.credentials,
    bio: r.bio,
    bioLong: r.bioLong,
    languages: strArray(r.languages),
    links: linkArray(r.links),
    serviceItemIds: strArray(r.serviceItemIds),
    gallery: galleryArray(r.gallery).map((g) => ({ id: g.id })),
    hiddenFields: strArray(r.hiddenFields).filter((f): f is ProfileField => hidden.has(f)),
    showToClients: r.showToClients,
  };
}

/** Todos los perfiles (propietario/admin) o solo el propio. */
export async function listProfiles(organizationId: string, onlyUserId?: string): Promise<MemberProfileDto[]> {
  await ensureMemberProfiles(organizationId);
  const rows = await getDb()
    .select()
    .from(schema.agendaProfessional)
    .where(
      scoped(
        schema.agendaProfessional.organizationId,
        organizationId,
        onlyUserId ? eq(schema.agendaProfessional.userId, onlyUserId) : undefined
      )
    )
    .orderBy(schema.agendaProfessional.createdAt);
  return rows.filter((r) => r.userId).map(toDto);
}

export async function getProfileRow(organizationId: string, userId: string): Promise<Row | null> {
  if (!(await isMemberOf(organizationId, userId))) return null;
  await ensureMemberProfiles(organizationId);
  const rows = await getDb()
    .select()
    .from(schema.agendaProfessional)
    .where(scoped(schema.agendaProfessional.organizationId, organizationId, eq(schema.agendaProfessional.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

/** Artículos del catálogo para elegir «servicios» (id + nombre). Sin depender de la bandera: es solo lectura. */
export async function listCatalogChoices(organizationId: string): Promise<{ id: string; name: string }[]> {
  return getDb()
    .select({ id: schema.catalogItem.id, name: schema.catalogItem.name })
    .from(schema.catalogItem)
    .where(scoped(schema.catalogItem.organizationId, organizationId))
    .orderBy(schema.catalogItem.name);
}

export async function serviceNamesFor(organizationId: string, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await getDb()
    .select({ id: schema.catalogItem.id, name: schema.catalogItem.name })
    .from(schema.catalogItem)
    .where(scoped(schema.catalogItem.organizationId, organizationId, inArray(schema.catalogItem.id, ids)));
  const byId = new Map(rows.map((r) => [r.id, r.name]));
  return ids.map((i) => byId.get(i)).filter((n): n is string => Boolean(n));
}

/* ------------------------------ escritura ------------------------------ */

const clean = (v: string | null | undefined) => (v == null ? null : v.trim() || null);

export async function updateProfile(
  organizationId: string,
  userId: string,
  patch: ProfilePatch
): Promise<MemberProfileDto | null> {
  const row = await getProfileRow(organizationId, userId);
  if (!row) return null;
  const set: Partial<typeof schema.agendaProfessional.$inferInsert> = {};
  if (patch.publicName !== undefined) set.publicName = clean(patch.publicName);
  if (patch.title !== undefined) set.title = clean(patch.title);
  if (patch.specialty !== undefined) set.specialty = clean(patch.specialty);
  if (patch.yearsExperience !== undefined) set.yearsExperience = patch.yearsExperience;
  if (patch.credentials !== undefined) set.credentials = clean(patch.credentials);
  if (patch.bio !== undefined) set.bio = clean(patch.bio);
  if (patch.bioLong !== undefined) set.bioLong = clean(patch.bioLong);
  if (patch.languages !== undefined) set.languages = [...new Set(patch.languages)];
  if (patch.links !== undefined) set.links = patch.links;
  if (patch.hiddenFields !== undefined) set.hiddenFields = [...new Set(patch.hiddenFields)];
  if (patch.showToClients !== undefined) set.showToClients = patch.showToClients;
  if (patch.serviceItemIds !== undefined) {
    // Solo artículos de ESTE negocio: un id ajeno o inexistente se descarta.
    const valid = new Set((await serviceNamesIds(organizationId, patch.serviceItemIds)));
    set.serviceItemIds = [...new Set(patch.serviceItemIds)].filter((i) => valid.has(i));
  }
  if (Object.keys(set).length > 0) {
    await getDb()
      .update(schema.agendaProfessional)
      .set(set)
      .where(scoped(schema.agendaProfessional.organizationId, organizationId, eq(schema.agendaProfessional.id, row.id)));
  }
  // Lo que atiende esta persona cambió: el servicio de agenda de cada artículo afectado se pone al día.
  if (set.serviceItemIds) {
    const before = new Set(strArray(row.serviceItemIds));
    const after = new Set(strArray(set.serviceItemIds));
    const changed = [...new Set([...before, ...after])].filter((i) => before.has(i) !== after.has(i));
    for (const itemId of changed) await syncLinkedServiceSafe(organizationId, itemId);
  }
  const fresh = await getProfileRow(organizationId, userId);
  return fresh ? toDto(fresh) : null;
}

async function serviceNamesIds(organizationId: string, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await getDb()
    .select({ id: schema.catalogItem.id })
    .from(schema.catalogItem)
    .where(scoped(schema.catalogItem.organizationId, organizationId, inArray(schema.catalogItem.id, ids)));
  return rows.map((r) => r.id);
}

/* ------------------------------ galería ------------------------------ */

function galleryDir(organizationId: string, professionalId: string): string {
  return path.join(getEnv().MEDIA_DIR, organizationId, "team", professionalId);
}

/** Ruta absoluta segura: el nombre guardado nunca puede escapar de la carpeta del perfil. */
function galleryFile(organizationId: string, professionalId: string, fileName: string): string {
  return path.join(galleryDir(organizationId, professionalId), path.basename(fileName));
}

export async function addGalleryImage(organizationId: string, userId: string, bytes: Buffer): Promise<GalleryImage> {
  if (bytes.byteLength === 0) throw new ProfileError(422, "No llegó ningún archivo.");
  if (bytes.byteLength > GALLERY_MAX_BYTES) throw new ProfileError(413, "La imagen pesa más de 3 MB.");
  const row = await getProfileRow(organizationId, userId);
  if (!row) throw new ProfileError(404, "Miembro no encontrado");
  const current = galleryArray(row.gallery);
  if (current.length >= GALLERY_MAX) throw new ProfileError(409, `La galería admite hasta ${GALLERY_MAX} imágenes.`);
  let webp: Buffer;
  try {
    const meta = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
    if (!meta.format || !["jpeg", "png", "webp"].includes(meta.format)) {
      throw new ProfileError(422, "Sube una imagen JPG, PNG o WebP.");
    }
    webp = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" })
      .rotate()
      .resize(GALLERY_SIDE, GALLERY_SIDE, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
  } catch (err) {
    if (err instanceof ProfileError) throw err;
    throw new ProfileError(422, "El archivo no es una imagen válida.");
  }
  const id = newId("mediaAsset");
  const fileName = `${id}.webp`;
  const file = galleryFile(organizationId, row.id, fileName);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, webp);
  const image = { id, path: fileName };
  await getDb()
    .update(schema.agendaProfessional)
    .set({ gallery: [...current, image] })
    .where(scoped(schema.agendaProfessional.organizationId, organizationId, eq(schema.agendaProfessional.id, row.id)));
  return image;
}

export async function removeGalleryImage(organizationId: string, userId: string, imageId: string): Promise<boolean> {
  const row = await getProfileRow(organizationId, userId);
  if (!row) return false;
  const current = galleryArray(row.gallery);
  const target = current.find((g) => g.id === imageId);
  if (!target) return false;
  await getDb()
    .update(schema.agendaProfessional)
    .set({ gallery: current.filter((g) => g.id !== imageId) })
    .where(scoped(schema.agendaProfessional.organizationId, organizationId, eq(schema.agendaProfessional.id, row.id)));
  await rm(galleryFile(organizationId, row.id, target.path), { force: true });
  return true;
}

export async function readGalleryImage(organizationId: string, userId: string, imageId: string): Promise<Buffer | null> {
  const row = await getProfileRow(organizationId, userId);
  const target = row ? galleryArray(row.gallery).find((g) => g.id === imageId) : null;
  if (!row || !target) return null;
  try {
    return await readFile(galleryFile(organizationId, row.id, target.path));
  } catch {
    return null;
  }
}

/** Para Parte 3: ruta en disco de una imagen de la galería (o null). */
export async function galleryImagePaths(organizationId: string, userId: string): Promise<string[]> {
  const row = await getProfileRow(organizationId, userId);
  return row ? galleryArray(row.gallery).map((g) => galleryFile(organizationId, row.id, g.path)) : [];
}
