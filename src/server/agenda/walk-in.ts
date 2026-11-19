import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { normalizeMx } from "@/lib/meta/client";
import { createLeadForContact } from "@/server/inbox/lead-activity";

export class WalkInPhoneError extends Error {}

/**
 * Contacto para agendar a alguien que no ha escrito por ningún canal (sin
 * redes, de mostrador o por llamada). Con teléfono (en dígitos, con código de
 * país) se reutiliza el contacto si ya existe; sin él se crea uno sin
 * identidad de canal: `walkin:<id>` no es un teléfono ni un BSUID, así que
 * ningún envío por WhatsApp se intenta a ese contacto (no tiene destinatario).
 * Entra al Pipeline como cualquier alta manual.
 */
export async function findOrCreateWalkInContact(input: {
  organizationId: string;
  /** null = lo dio de alta el propio cliente desde la reserva pública (no hay operador). */
  actorUserId: string | null;
  name: string;
  phone?: string | null;
}): Promise<string> {
  const db = getDb();
  const digits = (input.phone ?? "").replace(/\D/g, "");
  if (digits && !/^\d{7,15}$/.test(digits)) {
    throw new WalkInPhoneError("Teléfono en dígitos, con código de país (ej. 5215512345678)");
  }
  const phone = digits ? normalizeMx(digits) : null;

  if (phone) {
    const [existing] = await db
      .select({ id: schema.contact.id })
      .from(schema.contact)
      .where(
        and(
          eq(schema.contact.organizationId, input.organizationId),
          eq(schema.contact.channel, "whatsapp"),
          eq(schema.contact.waIdentity, phone)
        )
      )
      .limit(1);
    if (existing) return existing.id;
  }

  const id = newId("contact");
  await db.insert(schema.contact).values({
    id,
    organizationId: input.organizationId,
    name: input.name,
    nameSource: "manual",
    phone,
    waIdentity: phone ?? `walkin:${id}`,
    source: "otro",
  });
  // Sin lead sería invisible en el Pipeline; si el tablero no tiene etapas abiertas no se frena la cita.
  await createLeadForContact({
    organizationId: input.organizationId,
    contactId: id,
    source: input.actorUserId ? "dueno" : "sistema",
    actorUserId: input.actorUserId,
  }).catch(() => null);
  return id;
}
