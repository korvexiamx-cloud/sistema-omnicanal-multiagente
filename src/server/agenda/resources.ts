import { and, count, eq, gte, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { parseDurationMinutes } from "@/lib/duration";
import { normalizeMaxConcurrent, normalizePlaceNumbers } from "@/lib/shared-place";
import { scoped } from "@/lib/db/tenant";
import { normalizeWeeklyHours, type WeeklyHours } from "@/server/agenda/settings";

/**
 * Profesionales (quién atiende) y servicios (qué duración tiene cada cosa).
 * Sin ninguno dado de alta la agenda es la de siempre: un calendario y una
 * duración. Con profesionales, cada uno tiene su propio calendario; con
 * servicios, la duración de la cita sale del servicio elegido.
 */

export type Professional = {
  id: string;
  name: string;
  userId: string | null;
  /** NULL = no está en ninguna sucursal (021). */
  locationId: string | null;
  /** Lugares de su ubicación que puede usar (sillón 1, 2…); NULL = cualquiera. Ver `lib/shared-place.ts`. */
  placeNumbers?: number[] | null;
  /** NULL = usa el horario de su sucursal, o el general si tampoco tiene. */
  weeklyHours: WeeklyHours | null;
  /** Reglas propias de agenda; NULL = las del negocio. */
  bufferMinutes?: number | null;
  minNoticeMinutes?: number | null;
  maxDaysAhead?: number | null;
  specialty: string | null;
  bio: string | null;
  photoUrl: string | null;
  telegramId: string | null;
  messengerId: string | null;
  instagramId: string | null;
  phone: string | null;
  /** Instrucciones propias del modo staff (020) para esta persona; NULL = solo el genérico. */
  staffPrompt: string | null;
  active: boolean;
};

export type AgendaService = {
  id: string;
  name: string;
  /** Si viene del Catálogo (`catalogItemId`), es la duración vigente de ese artículo. */
  durationMinutes: number;
  /** Artículo del Catálogo del que sale la duración; null = servicio manual (duración propia). */
  catalogItemId?: string | null;
  /** Vacío = cualquier profesional puede hacerlo. */
  professionalIds: string[];
  active: boolean;
  /** Minutos que suma cada persona después de la primera en una cita de grupo (0 = no alarga). */
  extraMinutesPerPerson: number;
  /** true = el monto se multiplica por las personas; false = precio fijo. */
  pricePerPerson: boolean;
  /** Del Catálogo («Con videollamada»): la cita sale con su propio enlace de Google Meet. */
  videoCall?: boolean;
};

export type AgendaLocation = {
  id: string;
  name: string;
  address: string | null;
  description: string | null;
  /** Características en lista corta ("Pasto sintético", "Iluminación LED"…). */
  features: string[];
  capacity: number | null;
  /** Tarifas o condiciones en texto libre. */
  pricingNote: string | null;
  googleMapsUrl: string | null;
  appleMapsUrl: string | null;
  /** ¿Se reserva/renta el lugar mismo (salón, sala…), sin persona de por medio? */
  bookable: boolean;
  /** Duraciones reservables en minutos (siempre al menos una). */
  rentalMinutes: number[];
  /** Cada cuántos minutos puede empezar una reserva. */
  rentalStepMinutes: number;
  /** Tarifa por hora en centavos; null = sin tarifa numérica. */
  hourlyPriceCents: number | null;
  priceCurrency: string;
  /** NULL = usa el horario general del negocio. */
  weeklyHours: WeeklyHours | null;
  /** Atenciones al mismo tiempo que admite el lugar, sin importar el profesional; NULL = sin límite. */
  maxConcurrent: number | null;
  active: boolean;
};

const SERVICE_LIMITS = { min: 5, max: 600 } as const;

/** Duraciones de renta válidas (15 min a 12 h), sin repetir y ordenadas; sin datos = [60]. */
export function normalizeRentalMinutes(raw: unknown): number[] {
  const list = Array.isArray(raw) ? raw : [];
  const ok = [...new Set(list.map((n) => Math.round(Number(n))).filter((n) => Number.isFinite(n) && n >= 15 && n <= 720))].sort((a, b) => a - b);
  return ok.length ? ok : [60];
}

function toLocation(r: typeof schema.agendaLocation.$inferSelect): AgendaLocation {
  return {
    id: r.id,
    name: r.name,
    address: r.address,
    description: r.description,
    features: Array.isArray(r.features) ? r.features.filter((f): f is string => typeof f === "string") : [],
    capacity: r.capacity,
    pricingNote: r.pricingNote,
    googleMapsUrl: r.googleMapsUrl,
    appleMapsUrl: r.appleMapsUrl,
    bookable: r.bookable,
    rentalMinutes: normalizeRentalMinutes(r.rentalMinutes),
    rentalStepMinutes: r.rentalStepMinutes,
    hourlyPriceCents: r.hourlyPriceCents,
    priceCurrency: r.priceCurrency,
    weeklyHours: r.weeklyHours ? normalizeWeeklyHours(r.weeklyHours) : null,
    maxConcurrent: normalizeMaxConcurrent(r.maxConcurrent),
    active: r.active,
  };
}

function toProfessional(r: typeof schema.agendaProfessional.$inferSelect): Professional {
  return {
    id: r.id,
    name: r.name,
    userId: r.userId,
    locationId: r.locationId,
    placeNumbers: normalizePlaceNumbers(r.placeNumbers),
    weeklyHours: r.weeklyHours ? normalizeWeeklyHours(r.weeklyHours) : null,
    bufferMinutes: r.bufferMinutes ?? null,
    minNoticeMinutes: r.minNoticeMinutes ?? null,
    maxDaysAhead: r.maxDaysAhead ?? null,
    specialty: r.specialty,
    bio: r.bio,
    photoUrl: r.photoUrl,
    telegramId: r.telegramId,
    messengerId: r.messengerId,
    instagramId: r.instagramId,
    phone: r.phone,
    staffPrompt: r.staffPrompt,
    active: r.active,
  };
}

function toService(r: typeof schema.agendaService.$inferSelect): AgendaService {
  return {
    id: r.id,
    name: r.name,
    durationMinutes: r.durationMinutes,
    catalogItemId: r.catalogItemId,
    professionalIds: r.professionalIds ?? [],
    active: r.active,
    extraMinutesPerPerson: r.extraMinutesPerPerson,
    pricePerPerson: r.pricePerPerson,
  };
}

export async function listLocations(
  organizationId: string,
  opts?: { onlyActive?: boolean }
): Promise<AgendaLocation[]> {
  const rows = await getDb()
    .select()
    .from(schema.agendaLocation)
    .where(
      scoped(
        schema.agendaLocation.organizationId,
        organizationId,
        opts?.onlyActive ? eq(schema.agendaLocation.active, true) : undefined
      )
    )
    .orderBy(schema.agendaLocation.createdAt);
  return rows.map(toLocation);
}

export async function createLocation(
  organizationId: string,
  input: { name: string; address?: string | null; weeklyHours?: unknown }
): Promise<AgendaLocation | null> {
  const inserted = await getDb()
    .insert(schema.agendaLocation)
    .values({
      id: newId("agendaLocation"),
      organizationId,
      name: input.name.trim(),
      address: input.address?.trim() || null,
      weeklyHours: input.weeklyHours ? normalizeWeeklyHours(input.weeklyHours) : null,
    })
    .onConflictDoNothing()
    .returning();
  return inserted[0] ? toLocation(inserted[0]) : null;
}

export async function updateLocation(
  organizationId: string,
  id: string,
  patch: {
    name?: string;
    address?: string | null;
    description?: string | null;
    features?: string[];
    capacity?: number | null;
    pricingNote?: string | null;
    googleMapsUrl?: string | null;
    appleMapsUrl?: string | null;
    bookable?: boolean;
    rentalMinutes?: number[];
    rentalStepMinutes?: number;
    hourlyPriceCents?: number | null;
    priceCurrency?: string;
    /** null explícito = volver al horario general. */
    weeklyHours?: unknown;
    /** null explícito = sin límite de atenciones al mismo tiempo. */
    maxConcurrent?: number | null;
    active?: boolean;
  }
): Promise<AgendaLocation | null> {
  const set: Partial<typeof schema.agendaLocation.$inferInsert> = {};
  if (patch.name !== undefined) set.name = patch.name.trim();
  if (patch.address !== undefined) set.address = patch.address?.trim() || null;
  if (patch.description !== undefined) set.description = patch.description?.trim() || null;
  if (patch.features !== undefined) set.features = [...new Set(patch.features.map((f) => f.trim()).filter(Boolean))];
  if (patch.capacity !== undefined) set.capacity = patch.capacity;
  if (patch.pricingNote !== undefined) set.pricingNote = patch.pricingNote?.trim() || null;
  if (patch.googleMapsUrl !== undefined) set.googleMapsUrl = patch.googleMapsUrl?.trim() || null;
  if (patch.appleMapsUrl !== undefined) set.appleMapsUrl = patch.appleMapsUrl?.trim() || null;
  if (patch.bookable !== undefined) set.bookable = patch.bookable;
  if (patch.rentalMinutes !== undefined) set.rentalMinutes = normalizeRentalMinutes(patch.rentalMinutes);
  if (patch.rentalStepMinutes !== undefined) set.rentalStepMinutes = patch.rentalStepMinutes;
  if (patch.hourlyPriceCents !== undefined) set.hourlyPriceCents = patch.hourlyPriceCents;
  if (patch.priceCurrency !== undefined) set.priceCurrency = patch.priceCurrency;
  if (patch.weeklyHours !== undefined) {
    set.weeklyHours = patch.weeklyHours === null ? null : normalizeWeeklyHours(patch.weeklyHours);
  }
  if (patch.maxConcurrent !== undefined) set.maxConcurrent = normalizeMaxConcurrent(patch.maxConcurrent);
  if (patch.active !== undefined) set.active = patch.active;
  if (Object.keys(set).length === 0) return null;
  const updated = await getDb()
    .update(schema.agendaLocation)
    .set(set)
    .where(scoped(schema.agendaLocation.organizationId, organizationId, eq(schema.agendaLocation.id, id)))
    .returning();
  return updated[0] ? toLocation(updated[0]) : null;
}

/** No se puede borrar un recurso que todavía tiene citas futuras agendadas (la ruta responde 409). */
export class ResourceInUseError extends Error {
  constructor(
    message: string,
    public count: number
  ) {
    super(message);
    this.name = "ResourceInUseError";
  }
}

/**
 * Borra un lugar o una persona. Antes: (1) si tiene citas futuras agendadas se rechaza con `ResourceInUseError`
 * (hay que reasignarlas o cancelarlas); (2) sus BLOQUEOS se borran con él, porque `ON DELETE SET NULL` los
 * convertiría en bloqueos de TODO el negocio. Las citas pasadas se conservan (quedan sin lugar/persona).
 */
async function deleteResourceWithBlocks(
  organizationId: string,
  kind: "location" | "professional",
  id: string
): Promise<boolean> {
  const resource = kind === "location" ? schema.agendaLocation : schema.agendaProfessional;
  const column = kind === "location" ? schema.booking.locationId : schema.booking.professionalId;
  return getDb().transaction(async (tx) => {
    const [exists] = await tx
      .select({ id: resource.id })
      .from(resource)
      .where(scoped(resource.organizationId, organizationId, eq(resource.id, id)))
      .limit(1);
    if (!exists) return false;
    const [future] = await tx
      .select({ n: count() })
      .from(schema.booking)
      .where(
        scoped(
          schema.booking.organizationId,
          organizationId,
          and(
            eq(column, id),
            eq(schema.booking.kind, "session"),
            eq(schema.booking.status, "agendada"),
            gte(schema.booking.scheduledAt, new Date())
          )
        )
      );
    const pending = Number(future?.n ?? 0);
    if (pending > 0) {
      throw new ResourceInUseError(
        `Tiene ${pending} cita(s) futura(s) agendada(s). Reasígnalas o cancélalas antes de borrar.`,
        pending
      );
    }
    await tx
      .delete(schema.booking)
      .where(scoped(schema.booking.organizationId, organizationId, and(eq(column, id), eq(schema.booking.kind, "block"))));
    await tx.delete(resource).where(scoped(resource.organizationId, organizationId, eq(resource.id, id)));
    return true;
  });
}

/** Las citas pasadas y profesionales ya asignados a esta sucursal se conservan (`locationId` cae a NULL); sus cierres se borran. */
export async function deleteLocation(organizationId: string, id: string): Promise<boolean> {
  return deleteResourceWithBlocks(organizationId, "location", id);
}

export async function listProfessionals(
  organizationId: string,
  opts?: { onlyActive?: boolean }
): Promise<Professional[]> {
  const rows = await getDb()
    .select()
    .from(schema.agendaProfessional)
    .where(
      scoped(
        schema.agendaProfessional.organizationId,
        organizationId,
        opts?.onlyActive ? eq(schema.agendaProfessional.active, true) : undefined
      )
    )
    .orderBy(schema.agendaProfessional.createdAt);
  return rows.map(toProfessional);
}

/**
 * Cada miembro del equipo ES un profesional con su propia agenda: se le crea
 * el perfil la primera vez (nombre de su cuenta, horario general por defecto).
 * Idempotente: el índice único (organización, usuario) evita duplicados.
 */
export async function ensureMemberProfiles(organizationId: string): Promise<void> {
  const db = getDb();
  const members = await db
    .select({ userId: schema.member.userId, name: schema.user.name })
    .from(schema.member)
    .innerJoin(schema.user, eq(schema.member.userId, schema.user.id))
    .where(scoped(schema.member.organizationId, organizationId));
  if (members.length === 0) return;
  const existing = await db
    .select({ userId: schema.agendaProfessional.userId })
    .from(schema.agendaProfessional)
    .where(scoped(schema.agendaProfessional.organizationId, organizationId));
  const have = new Set(existing.map((e) => e.userId));
  const missing = members.filter((m) => !have.has(m.userId));
  if (missing.length === 0) return;
  await db
    .insert(schema.agendaProfessional)
    .values(
      missing.map((m) => ({
        id: newId("agendaProfessional"),
        organizationId,
        name: m.name,
        userId: m.userId,
      }))
    )
    .onConflictDoNothing();
}

export async function listServices(
  organizationId: string,
  opts?: { onlyActive?: boolean }
): Promise<AgendaService[]> {
  const rows = await getDb()
    .select()
    .from(schema.agendaService)
    .where(
      scoped(
        schema.agendaService.organizationId,
        organizationId,
        opts?.onlyActive ? eq(schema.agendaService.active, true) : undefined
      )
    )
    .orderBy(schema.agendaService.createdAt);
  return applyCatalogDurations(organizationId, rows.map(toService));
}

/**
 * La duración de un servicio ligado al Catálogo es la del artículo: si el
 * catálogo dice "45 min", así dura la cita. Un texto que no es duración de
 * cita ("8 semanas") o un artículo borrado dejan la que el servicio ya tenía.
 */
async function applyCatalogDurations(organizationId: string, list: AgendaService[]): Promise<AgendaService[]> {
  const ids = [...new Set(list.map((s) => s.catalogItemId).filter((v): v is string => !!v))];
  if (ids.length === 0) return list;
  const items = await getDb()
    .select({
      id: schema.catalogItem.id,
      attributes: schema.catalogItem.attributes,
      videoCall: schema.catalogItem.videoCall,
    })
    .from(schema.catalogItem)
    .where(scoped(schema.catalogItem.organizationId, organizationId, inArray(schema.catalogItem.id, ids)));
  const minutes = new Map(items.map((i) => [i.id, parseDurationMinutes(i.attributes?.duracion)]));
  const video = new Map(items.map((i) => [i.id, i.videoCall]));
  return list.map((s) => {
    const m = s.catalogItemId ? minutes.get(s.catalogItemId) : null;
    const withVideo = s.catalogItemId ? { ...s, videoCall: video.get(s.catalogItemId) === true } : s;
    return m ? { ...withVideo, durationMinutes: clampDuration(m) } : withVideo;
  });
}

export async function createProfessional(
  organizationId: string,
  input: { name: string; userId?: string | null; locationId?: string | null; weeklyHours?: unknown }
): Promise<Professional | null> {
  const inserted = await getDb()
    .insert(schema.agendaProfessional)
    .values({
      id: newId("agendaProfessional"),
      organizationId,
      name: input.name.trim(),
      userId: input.userId ?? null,
      locationId: input.locationId ?? null,
      weeklyHours: input.weeklyHours ? normalizeWeeklyHours(input.weeklyHours) : null,
    })
    .onConflictDoNothing()
    .returning();
  return inserted[0] ? toProfessional(inserted[0]) : null;
}

export async function updateProfessional(
  organizationId: string,
  id: string,
  patch: {
    name?: string;
    userId?: string | null;
    /** null explícito = quitarlo de su sucursal. */
    locationId?: string | null;
    /** Lugares que puede usar dentro de su ubicación; null o vacío = cualquiera. */
    placeNumbers?: number[] | null;
    /** null explícito = volver al horario general. */
    weeklyHours?: unknown;
    specialty?: string | null;
    bio?: string | null;
    photoUrl?: string | null;
    telegramId?: string | null;
    messengerId?: string | null;
    instagramId?: string | null;
    phone?: string | null;
    staffPrompt?: string | null;
    active?: boolean;
    /** null explícito = volver a la regla del negocio. */
    bufferMinutes?: number | null;
    minNoticeMinutes?: number | null;
    maxDaysAhead?: number | null;
  }
): Promise<Professional | null> {
  const set: Partial<typeof schema.agendaProfessional.$inferInsert> = {};
  if (patch.name !== undefined) set.name = patch.name.trim();
  if (patch.userId !== undefined) set.userId = patch.userId;
  if (patch.locationId !== undefined) set.locationId = patch.locationId;
  if (patch.placeNumbers !== undefined) set.placeNumbers = normalizePlaceNumbers(patch.placeNumbers);
  if (patch.weeklyHours !== undefined) {
    set.weeklyHours = patch.weeklyHours === null ? null : normalizeWeeklyHours(patch.weeklyHours);
  }
  if (patch.specialty !== undefined) set.specialty = patch.specialty?.trim() || null;
  if (patch.bio !== undefined) set.bio = patch.bio?.trim() || null;
  if (patch.photoUrl !== undefined) set.photoUrl = patch.photoUrl?.trim() || null;
  if (patch.telegramId !== undefined) set.telegramId = patch.telegramId?.trim() || null;
  if (patch.messengerId !== undefined) set.messengerId = patch.messengerId?.trim() || null;
  if (patch.instagramId !== undefined) set.instagramId = patch.instagramId?.trim() || null;
  if (patch.phone !== undefined) set.phone = patch.phone?.trim() || null;
  if (patch.staffPrompt !== undefined) set.staffPrompt = patch.staffPrompt?.trim() || null;
  if (patch.active !== undefined) set.active = patch.active;
  if (patch.bufferMinutes !== undefined) set.bufferMinutes = patch.bufferMinutes;
  if (patch.minNoticeMinutes !== undefined) set.minNoticeMinutes = patch.minNoticeMinutes;
  if (patch.maxDaysAhead !== undefined) set.maxDaysAhead = patch.maxDaysAhead;
  if (Object.keys(set).length === 0) return null;
  const updated = await getDb()
    .update(schema.agendaProfessional)
    .set(set)
    .where(
      scoped(
        schema.agendaProfessional.organizationId,
        organizationId,
        eq(schema.agendaProfessional.id, id)
      )
    )
    .returning();
  return updated[0] ? toProfessional(updated[0]) : null;
}

export async function deleteProfessional(organizationId: string, id: string): Promise<boolean> {
  return deleteResourceWithBlocks(organizationId, "professional", id);
}

export async function createService(
  organizationId: string,
  input: { name: string; durationMinutes?: number; catalogItemId?: string | null; professionalIds?: string[] }
): Promise<AgendaService | null> {
  let duration = input.durationMinutes;
  let catalogItemId: string | null = null;
  if (input.catalogItemId) {
    const [item] = await getDb()
      .select({ id: schema.catalogItem.id, attributes: schema.catalogItem.attributes })
      .from(schema.catalogItem)
      .where(scoped(schema.catalogItem.organizationId, organizationId, eq(schema.catalogItem.id, input.catalogItemId)))
      .limit(1);
    if (item) {
      catalogItemId = item.id;
      duration = parseDurationMinutes(item.attributes?.duracion) ?? duration;
    }
  }
  const inserted = await getDb()
    .insert(schema.agendaService)
    .values({
      id: newId("agendaService"),
      organizationId,
      name: input.name.trim(),
      durationMinutes: clampDuration(duration ?? 30),
      catalogItemId,
      professionalIds: input.professionalIds?.length ? input.professionalIds : null,
    })
    .onConflictDoNothing()
    .returning();
  if (!inserted[0]) return null;
  const [created] = await applyCatalogDurations(organizationId, [toService(inserted[0])]);
  return created ?? null;
}

export async function updateService(
  organizationId: string,
  id: string,
  patch: {
    name?: string;
    durationMinutes?: number;
    professionalIds?: string[];
    active?: boolean;
    extraMinutesPerPerson?: number;
    pricePerPerson?: boolean;
  }
): Promise<AgendaService | null> {
  const set: Partial<typeof schema.agendaService.$inferInsert> = {};
  if (patch.name !== undefined) set.name = patch.name.trim();
  if (patch.durationMinutes !== undefined) set.durationMinutes = clampDuration(patch.durationMinutes);
  if (patch.professionalIds !== undefined) {
    set.professionalIds = patch.professionalIds.length ? patch.professionalIds : null;
  }
  if (patch.active !== undefined) set.active = patch.active;
  if (patch.extraMinutesPerPerson !== undefined) set.extraMinutesPerPerson = patch.extraMinutesPerPerson;
  if (patch.pricePerPerson !== undefined) set.pricePerPerson = patch.pricePerPerson;
  if (Object.keys(set).length === 0) return null;
  const updated = await getDb()
    .update(schema.agendaService)
    .set(set)
    .where(
      scoped(schema.agendaService.organizationId, organizationId, eq(schema.agendaService.id, id))
    )
    .returning();
  if (!updated[0]) return null;
  const [row] = await applyCatalogDurations(organizationId, [toService(updated[0])]);
  return row ?? null;
}

export async function deleteService(organizationId: string, id: string): Promise<boolean> {
  const deleted = await getDb()
    .delete(schema.agendaService)
    .where(
      scoped(schema.agendaService.organizationId, organizationId, eq(schema.agendaService.id, id))
    )
    .returning({ id: schema.agendaService.id });
  return deleted.length > 0;
}

function clampDuration(n: number): number {
  if (!Number.isFinite(n)) return SERVICE_LIMITS.min;
  return Math.max(SERVICE_LIMITS.min, Math.min(SERVICE_LIMITS.max, Math.round(n)));
}

/** Compara sin acentos ni mayúsculas: el modelo escribe "Servicio A" o "servicio a". */
export function norm(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
}

export function matchByName<T extends { name: string }>(
  items: T[],
  name: string | undefined
): T | null {
  if (!name?.trim()) return null;
  const target = norm(name);
  return items.find((i) => norm(i.name) === target) ?? null;
}

/** Qué profesionales pueden hacer este servicio (vacío en el servicio = todos). */
export function professionalsForService(
  professionals: Professional[],
  service: AgendaService | null
): Professional[] {
  if (!service || service.professionalIds.length === 0) return professionals;
  return professionals.filter((p) => service.professionalIds.includes(p.id));
}

export async function getProfessional(
  organizationId: string,
  id: string
): Promise<Professional | null> {
  const rows = await getDb()
    .select()
    .from(schema.agendaProfessional)
    .where(
      and(
        eq(schema.agendaProfessional.organizationId, organizationId),
        eq(schema.agendaProfessional.id, id)
      )
    )
    .limit(1);
  return rows[0] ? toProfessional(rows[0]) : null;
}
