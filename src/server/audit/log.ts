import { desc, eq, gte, inArray, lte, notInArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { MAIL_PREFIX } from "@/server/inbox/identity";

/**
 * Registra una acción sensible en la bitácora (`audit_log`). Nunca lanza: un
 * fallo al auditar no debe tumbar la acción que se está auditando — se
 * registra en consola y sigue.
 *
 * `actor` es `null` para acciones del sistema o de un cerebro externo por
 * `/api/bot/*` (sin sesión de usuario).
 */
export async function logAudit(params: {
  organizationId: string;
  actor: { userId: string; email?: string | null } | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    let actorEmail = params.actor?.email ?? null;
    // Los call sites solo tienen `userId` a mano la mayoría de las veces
    // (SessionContext no trae email); se resuelve aquí en vez de duplicar
    // el lookup en cada ruta.
    if (params.actor && !actorEmail) {
      const db = getDb();
      const rows = await db
        .select({ email: schema.user.email })
        .from(schema.user)
        .where(eq(schema.user.id, params.actor.userId))
        .limit(1);
      actorEmail = rows[0]?.email ?? null;
    }

    await getDb()
      .insert(schema.auditLog)
      .values({
        id: newId("auditLog"),
        organizationId: params.organizationId,
        actorUserId: params.actor?.userId ?? null,
        actorEmail,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId ?? null,
        metadata: params.metadata,
      });
  } catch (err) {
    console.error("[audit] no se pudo registrar:", params.action, err);
  }
}

type AuditEntryRow = {
  id: string;
  actorUserId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  /** A quién/qué se le hizo: nombre del contacto (con su teléfono o correo), del rol, del miembro… */
  entityLabel: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
};

export type AuditFilter = {
  from?: Date;
  to?: Date;
  actions?: string[];
  /** Acciones que no se listan (movimientos menores). */
  excludeActions?: string[];
  actorUserId?: string;
};

function identityText(waIdentity: string, phone: string | null): string | null {
  if (phone) return phone;
  if (waIdentity.startsWith(MAIL_PREFIX)) return waIdentity.slice(MAIL_PREFIX.length);
  return null;
}

/** Entradas de la bitácora de una organización, la más reciente primero, con nombres en vez de ids. */
export async function listAuditLog(
  organizationId: string,
  limit = 100,
  filter: AuditFilter = {}
): Promise<AuditEntryRow[]> {
  const db = getDb();
  const a = schema.auditLog;
  const rows = await db
    .select({
      id: a.id,
      actorUserId: a.actorUserId,
      actorEmail: a.actorEmail,
      action: a.action,
      entityType: a.entityType,
      entityId: a.entityId,
      metadata: a.metadata,
      createdAt: a.createdAt,
    })
    .from(a)
    .where(
      scoped(
        a.organizationId,
        organizationId,
        filter.from ? gte(a.createdAt, filter.from) : undefined,
        filter.to ? lte(a.createdAt, filter.to) : undefined,
        filter.actions && filter.actions.length > 0 ? inArray(a.action, filter.actions) : undefined,
        filter.excludeActions && filter.excludeActions.length > 0 ? notInArray(a.action, filter.excludeActions) : undefined,
        filter.actorUserId ? eq(a.actorUserId, filter.actorUserId) : undefined
      )
    )
    .orderBy(desc(a.createdAt))
    .limit(limit);

  const ids = (type: string) => [...new Set(rows.filter((r) => r.entityType === type && r.entityId).map((r) => r.entityId!))];
  const actorIds = [...new Set(rows.map((r) => r.actorUserId).filter((x): x is string => !!x))];
  const contactIds = ids("contact");
  const roleIds = ids("role");
  const memberIds = ids("member");

  const [actors, contacts, roles, members] = await Promise.all([
    actorIds.length
      ? db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user).where(inArray(schema.user.id, actorIds))
      : [],
    contactIds.length
      ? db
          .select({ id: schema.contact.id, name: schema.contact.name, phone: schema.contact.phone, waIdentity: schema.contact.waIdentity })
          .from(schema.contact)
          .where(scoped(schema.contact.organizationId, organizationId, inArray(schema.contact.id, contactIds)))
      : [],
    roleIds.length
      ? db
          .select({ id: schema.roleDefinition.id, name: schema.roleDefinition.name })
          .from(schema.roleDefinition)
          .where(scoped(schema.roleDefinition.organizationId, organizationId, inArray(schema.roleDefinition.id, roleIds)))
      : [],
    memberIds.length
      ? db
          .select({ id: schema.member.id, name: schema.user.name, email: schema.user.email })
          .from(schema.member)
          .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
          .where(scoped(schema.member.organizationId, organizationId, inArray(schema.member.id, memberIds)))
      : [],
  ]);
  const actorName = new Map(actors.map((x) => [x.id, x.name]));
  const label = new Map<string, string>();
  for (const c of contacts) {
    const extra = identityText(c.waIdentity, c.phone);
    label.set(`contact:${c.id}`, extra ? `${c.name} (${extra})` : c.name);
  }
  for (const r of roles) label.set(`role:${r.id}`, r.name);
  for (const m of members) label.set(`member:${m.id}`, `${m.name} (${m.email})`);

  return rows.map((r) => ({
    ...r,
    actorName: r.actorUserId ? (actorName.get(r.actorUserId) ?? null) : null,
    entityLabel: r.entityId ? (label.get(`${r.entityType}:${r.entityId}`) ?? null) : null,
  }));
}
