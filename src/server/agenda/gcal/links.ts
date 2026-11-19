import { and, eq, like } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { scoped } from "@/lib/db/tenant";

/** Con qué `booking.connector` se marcan los bloqueos importados de Google. */
export const IMPORT_CONNECTOR = "google-import";

export type GcalLink = {
  id: string;
  organizationId: string;
  professionalId: string | null;
  locationId: string | null;
  googleEmail: string | null;
  refreshToken: string;
  calendarId: string;
  status: "connected" | "error";
  lastSyncedAt: Date | null;
  lastError: string | null;
};

/** Lo que la UI puede ver: nunca el token. */
type GcalLinkPublic = {
  id: string;
  professionalId: string | null;
  locationId: string | null;
  googleEmail: string | null;
  calendarId: string;
  status: "connected" | "error";
  lastSyncedAt: string | null;
  lastError: string | null;
};

type Row = typeof schema.agendaGoogleLink.$inferSelect;

function toLink(r: Row): GcalLink {
  return {
    id: r.id,
    organizationId: r.organizationId,
    professionalId: r.professionalId,
    locationId: r.locationId,
    googleEmail: r.googleEmail,
    refreshToken: decryptSecret({ cipher: r.refreshTokenCipher, iv: r.refreshTokenIv, tag: r.refreshTokenTag }),
    calendarId: r.calendarId,
    status: r.status,
    lastSyncedAt: r.lastSyncedAt,
    lastError: r.lastError,
  };
}

export function toPublic(l: GcalLink): GcalLinkPublic {
  return {
    id: l.id,
    professionalId: l.professionalId,
    locationId: l.locationId,
    googleEmail: l.googleEmail,
    calendarId: l.calendarId,
    status: l.status,
    lastSyncedAt: l.lastSyncedAt ? l.lastSyncedAt.toISOString() : null,
    lastError: l.lastError,
  };
}

export async function getLinkForProfessional(organizationId: string, professionalId: string): Promise<GcalLink | null> {
  const rows = await getDb()
    .select()
    .from(schema.agendaGoogleLink)
    .where(
      scoped(
        schema.agendaGoogleLink.organizationId,
        organizationId,
        eq(schema.agendaGoogleLink.professionalId, professionalId)
      )
    )
    .limit(1);
  return rows[0] ? toLink(rows[0]) : null;
}

export async function getLinkForLocation(organizationId: string, locationId: string): Promise<GcalLink | null> {
  const rows = await getDb()
    .select()
    .from(schema.agendaGoogleLink)
    .where(
      scoped(schema.agendaGoogleLink.organizationId, organizationId, eq(schema.agendaGoogleLink.locationId, locationId))
    )
    .limit(1);
  return rows[0] ? toLink(rows[0]) : null;
}

/** Todos los vínculos conectados de la instancia (lo usa el barrido en segundo plano). */
export async function listAllConnectedLinks(): Promise<GcalLink[]> {
  const rows = await getDb()
    .select()
    .from(schema.agendaGoogleLink)
    .where(eq(schema.agendaGoogleLink.status, "connected"));
  return rows.map(toLink);
}

export async function saveLink(input: {
  organizationId: string;
  professionalId?: string | null;
  locationId?: string | null;
  googleEmail: string | null;
  refreshToken: string;
  calendarId?: string;
}): Promise<GcalLink> {
  if (Boolean(input.professionalId) === Boolean(input.locationId)) {
    throw new Error("Un vínculo es de una persona o de una ubicación, no de ambas");
  }
  const enc = encryptSecret(input.refreshToken);
  const values = {
    googleEmail: input.googleEmail,
    refreshTokenCipher: enc.cipher,
    refreshTokenIv: enc.iv,
    refreshTokenTag: enc.tag,
    calendarId: input.calendarId ?? "primary",
    status: "connected" as const,
    lastError: null,
    updatedAt: new Date(),
  };
  const existing = input.professionalId
    ? await getLinkForProfessional(input.organizationId, input.professionalId)
    : await getLinkForLocation(input.organizationId, input.locationId!);
  const db = getDb();
  if (existing) {
    await db.update(schema.agendaGoogleLink).set(values).where(eq(schema.agendaGoogleLink.id, existing.id));
  } else {
    await db.insert(schema.agendaGoogleLink).values({
      id: newId("agendaGoogleLink"),
      organizationId: input.organizationId,
      professionalId: input.professionalId ?? null,
      locationId: input.locationId ?? null,
      ...values,
    });
  }
  const saved = input.professionalId
    ? await getLinkForProfessional(input.organizationId, input.professionalId)
    : await getLinkForLocation(input.organizationId, input.locationId!);
  return saved!;
}

export async function markLinkSynced(id: string): Promise<void> {
  await getDb()
    .update(schema.agendaGoogleLink)
    .set({ lastSyncedAt: new Date(), lastError: null })
    .where(eq(schema.agendaGoogleLink.id, id));
}

/** El estado `error` se escribe de verdad: la UI pide reconectar en vez de fallar en silencio. */
export async function markLinkError(id: string, message: string, authBroken: boolean): Promise<void> {
  await getDb()
    .update(schema.agendaGoogleLink)
    .set({
      lastError: message.slice(0, 300),
      ...(authBroken ? { status: "error" as const } : {}),
      updatedAt: new Date(),
    })
    .where(eq(schema.agendaGoogleLink.id, id));
}

/**
 * Desconecta: borra el vínculo y los bloqueos importados de ese calendario.
 * Los eventos espejo que ya están en Google se quedan (son de la persona).
 */
export async function deleteLink(link: GcalLink): Promise<void> {
  const db = getDb();
  await db.delete(schema.agendaGoogleLink).where(eq(schema.agendaGoogleLink.id, link.id));
  await db
    .delete(schema.booking)
    .where(
      and(
        eq(schema.booking.organizationId, link.organizationId),
        eq(schema.booking.connector, IMPORT_CONNECTOR),
        like(schema.booking.externalRef, `${link.id}:%`)
      )
    );
}
