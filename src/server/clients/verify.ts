import { and, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { FB_PREFIX, IG_PREFIX, TG_PREFIX } from "@/server/inbox/identity";

export type RegisteredClient = { id: string; name: string; notes: string | null };

/**
 * ¿Quien escribe es un cliente registrado? Se compara su identidad en el canal (Telegram, Messenger, Instagram) o su
 * teléfono (últimos 10 dígitos) con los IDs que el negocio dio de alta. Mismo criterio que `findStaffProfessional`.
 * Dos clientes con el mismo ID = ambiguo: no se reconoce a ninguno. Nunca lanza.
 */
export async function findRegisteredClient(
  organizationId: string,
  contact: { channel: string; waIdentity: string; phone: string | null }
): Promise<RegisteredClient | null> {
  try {
    const t = schema.agentClient;
    const conds = [];
    if (contact.channel === "telegram" && contact.waIdentity.startsWith(TG_PREFIX)) {
      conds.push(sql`replace(trim(${t.telegramId}), '@', '') = ${contact.waIdentity.slice(TG_PREFIX.length).trim()}`);
    }
    if (contact.channel === "messenger" && contact.waIdentity.startsWith(FB_PREFIX)) {
      conds.push(sql`trim(${t.messengerId}) = ${contact.waIdentity.slice(FB_PREFIX.length)}`);
    }
    if (contact.channel === "instagram" && contact.waIdentity.startsWith(IG_PREFIX)) {
      conds.push(sql`trim(${t.instagramId}) = ${contact.waIdentity.slice(IG_PREFIX.length)}`);
    }
    const last10 = (contact.phone ?? "").replace(/\D/g, "").slice(-10);
    if (last10.length === 10) {
      conds.push(sql`right(regexp_replace(coalesce(${t.phone}, ''), '[^0-9]', '', 'g'), 10) = ${last10}`);
    }
    if (conds.length === 0) return null;
    const rows = await getDb()
      .select({ id: t.id, name: t.name, notes: t.notes })
      .from(t)
      .where(and(scoped(t.organizationId, organizationId), sql`(${sql.join(conds, sql` OR `)})`))
      .limit(2);
    return rows.length === 1 ? rows[0]! : null;
  } catch (err) {
    console.error(`[modo-clientes] no se pudo buscar al cliente: ${err}`);
    return null;
  }
}

export async function listClients(organizationId: string) {
  return getDb()
    .select()
    .from(schema.agentClient)
    .where(scoped(schema.agentClient.organizationId, organizationId))
    .orderBy(schema.agentClient.createdAt);
}

export async function deleteClient(organizationId: string, id: string): Promise<boolean> {
  const r = await getDb()
    .delete(schema.agentClient)
    .where(and(scoped(schema.agentClient.organizationId, organizationId), eq(schema.agentClient.id, id)))
    .returning({ id: schema.agentClient.id });
  return r.length > 0;
}
