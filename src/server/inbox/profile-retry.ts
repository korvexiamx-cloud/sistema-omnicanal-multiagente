import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { isFallbackContactName } from "@/lib/profile-lookup";

/**
 * ¿Hay que preguntarle a Meta el perfil (nombre y foto) de quien escribe? Sí si es un contacto nuevo, o si sigue con el
 * nombre de respaldo («Contacto de Messenger»): ahí se reintenta, pero como máximo UNA vez por hora por contacto (no un
 * viaje a Meta por mensaje). Un nombre ya real, o el que editó el operador, manda y no se vuelve a pedir. Es la misma
 * regla para Messenger e Instagram (antes Instagram preguntaba en CADA mensaje y fallaba en silencio).
 */
const RETRY_MS = 60 * 60 * 1000;
const lastTry = new Map<string, number>();

export async function needsProfile(
  organizationId: string,
  channel: "messenger" | "instagram",
  identity: string,
  now = Date.now()
): Promise<boolean> {
  const rows = await getDb()
    .select({ name: schema.contact.name, nameSource: schema.contact.nameSource })
    .from(schema.contact)
    .where(
      and(
        eq(schema.contact.organizationId, organizationId),
        eq(schema.contact.channel, channel),
        eq(schema.contact.waIdentity, identity)
      )
    )
    .limit(1);
  const row = rows[0];
  if (!row) return true;
  if (row.nameSource !== "perfil" || !isFallbackContactName(row.name)) return false;
  const key = `${organizationId}:${channel}:${identity}`;
  if (now - (lastTry.get(key) ?? 0) < RETRY_MS) return false;
  lastTry.set(key, now);
  return true;
}
