import { and, count, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { downloadProfileImage } from "@/server/inbox/profile-photo";
import { FB_PREFIX, IG_PREFIX } from "@/server/inbox/identity";
import { getInstagramCredentialsByOrg } from "@/server/instagram/credentials";
import { fetchMetaInstagramProfile } from "@/server/instagram/ingest";
import { getMessengerCredentialsByOrg } from "@/server/messenger/credentials";
import { fetchMessengerProfile } from "@/server/messenger/send";
import { publish } from "@/server/events/bus";
import { setChannelPhoto } from "@/server/contacts/photo";

/**
 * «Actualizar nombre y foto» de UN contacto de Messenger o Instagram, a pedido del operador: vuelve a preguntarle a Meta
 * ahora (no espera al siguiente mensaje) y dice el MOTIVO real si Meta no lo da. Respeta lo que el operador ya editó: un
 * nombre puesto a mano y una foto subida a mano no se pisan.
 */
type RefreshProfileResult = { ok: boolean; name: string | null; photoUpdated: boolean; message: string };

export async function refreshContactProfile(organizationId: string, contactId: string): Promise<RefreshProfileResult> {
  const db = getDb();
  const contact = (
    await db
      .select({
        id: schema.contact.id,
        channel: schema.contact.channel,
        waIdentity: schema.contact.waIdentity,
        nameSource: schema.contact.nameSource,
        photoManual: schema.contact.photoManual,
      })
      .from(schema.contact)
      .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)))
      .limit(1)
  )[0];
  const fail = (message: string): RefreshProfileResult => ({ ok: false, name: null, photoUpdated: false, message });
  if (!contact) return fail("Contacto no encontrado.");

  if (contact.channel === "whatsapp") {
    return fail("WhatsApp no entrega la foto del cliente (solo su nombre, que llega con sus mensajes). Súbela a mano.");
  }
  if (contact.channel !== "messenger" && contact.channel !== "instagram") {
    return fail("Este canal actualiza el nombre y la foto solo, con cada mensaje que llega.");
  }

  const creds =
    contact.channel === "messenger"
      ? await getMessengerCredentialsByOrg(organizationId)
      : await getInstagramCredentialsByOrg(organizationId);
  if (!creds) return fail("El canal no está conectado.");

  const prefix = contact.channel === "messenger" ? FB_PREFIX : IG_PREFIX;
  const platformId = contact.waIdentity.startsWith(prefix) ? contact.waIdentity.slice(prefix.length) : contact.waIdentity;

  // El último mensaje de la persona: de ahí se puede sacar quién lo mandó si el perfil no se entrega.
  const last = (
    await db
      .select({ waMessageId: schema.message.waMessageId })
      .from(schema.message)
      .innerJoin(schema.conversation, eq(schema.conversation.id, schema.message.conversationId))
      .where(scoped(schema.message.organizationId, organizationId, eq(schema.conversation.contactId, contactId), eq(schema.message.direction, "in")))
      .orderBy(desc(schema.message.createdAt))
      .limit(1)
  )[0];
  const messageId = last?.waMessageId?.replace(/^(fb_|ig_)/, "") ?? null;

  const lookup =
    contact.channel === "messenger"
      ? await fetchMessengerProfile(creds as Parameters<typeof fetchMessengerProfile>[0], platformId, { messageId })
      : await fetchMetaInstagramProfile(creds as Parameters<typeof fetchMetaInstagramProfile>[0], platformId, { messageId });

  let name: string | null = null;
  if (lookup.name && contact.nameSource !== "manual") {
    await db
      .update(schema.contact)
      .set({ name: lookup.name, nameSource: "perfil", updatedAt: new Date() })
      .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)));
    name = lookup.name;
  }

  let photoUpdated = false;
  if (lookup.picUrl && !contact.photoManual) {
    const bytes = await downloadProfileImage(lookup.picUrl);
    if (bytes) photoUpdated = await setChannelPhoto(organizationId, contactId, bytes);
  }

  publish(organizationId, { type: "conversation.updated", data: { conversation: { id: null } } });

  if (name || photoUpdated) {
    const parts = [name ? `nombre «${name}»` : null, photoUpdated ? "foto" : null].filter(Boolean);
    return { ok: true, name, photoUpdated, message: `Listo: se actualizó ${parts.join(" y ")}.` };
  }
  if (contact.nameSource === "manual" && lookup.name) {
    return { ok: true, name: null, photoUpdated, message: "El nombre lo editaste a mano, así que no se cambió." };
  }
  return fail(lookup.error ?? "Meta no devolvió nombre ni foto de esta persona.");
}

/* ───────── Actualizar de golpe a quien no tiene nombre o foto ───────── */

/** Quién todavía puede mejorarse: Messenger/Instagram, sin nombre real o sin foto, y no consultado en el último día. */
function missingProfileCondition(organizationId: string) {
  const c = schema.contact;
  const day = new Date(Date.now() - 24 * 60 * 60 * 1000);
  return scoped(
    c.organizationId,
    organizationId,
    inArray(c.channel, ["messenger", "instagram"]),
    or(
      // Sin nombre real: el de respaldo («Contacto de Messenger») y no editado a mano.
      and(sql`${c.name} like 'Contacto de %'`, sql`${c.nameSource} is distinct from 'manual'`),
      // Sin foto y sin foto subida a mano.
      and(isNull(c.photoPath), eq(c.photoManual, false))
    ),
    or(isNull(c.photoCheckedAt), lt(c.photoCheckedAt, day), sql`${c.name} like 'Contacto de %'`)
  );
}

export async function countMissingProfiles(organizationId: string): Promise<number> {
  const [row] = await getDb().select({ n: count() }).from(schema.contact).where(missingProfileCondition(organizationId));
  return Number(row?.n ?? 0);
}

type BulkRefreshResult = {
  checked: number;
  updated: number;
  failed: number;
  remaining: number;
  /** El motivo más común por el que Meta no los entregó (para explicarlo en pantalla). */
  reason: string | null;
};

const BULK_BATCH = 15;
const BULK_CONCURRENCY = 3;

/** Procesa hasta 15 contactos sin nombre o sin foto, de a 3 a la vez. Cada intento se anota para no repetirlo hoy. */
export async function refreshMissingProfiles(organizationId: string): Promise<BulkRefreshResult> {
  const db = getDb();
  const c = schema.contact;
  const rows = await db
    .select({ id: c.id })
    .from(c)
    .where(missingProfileCondition(organizationId))
    .orderBy(desc(c.updatedAt))
    .limit(BULK_BATCH);

  let updated = 0;
  let failed = 0;
  const reasons = new Map<string, number>();
  const queue = [...rows];
  const worker = async () => {
    for (let r = queue.shift(); r; r = queue.shift()) {
      try {
        const res = await refreshContactProfile(organizationId, r.id);
        if (res.ok && (res.name || res.photoUpdated)) updated++;
        else {
          failed++;
          reasons.set(res.message, (reasons.get(res.message) ?? 0) + 1);
        }
      } catch (err) {
        failed++;
        console.warn("[contactos] actualizar perfil falló:", err);
      } finally {
        // Anotado como consultado: si Meta no lo da hoy, no se vuelve a intentar en cada clic.
        await db
          .update(c)
          .set({ photoCheckedAt: new Date() })
          .where(scoped(c.organizationId, organizationId, eq(c.id, r.id)))
          .catch(() => null);
      }
    }
  };
  await Promise.all(Array.from({ length: BULK_CONCURRENCY }, worker));

  const top = [...reasons.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    checked: rows.length,
    updated,
    failed,
    remaining: await countMissingProfiles(organizationId),
    reason: top?.[0] ?? null,
  };
}
