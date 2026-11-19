import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import {
  BUILTIN_ROLES,
  CAPABILITY_IDS,
  PAGE_IDS,
  RESERVED_PAGE_IDS,
  accessFromDefinition,
  type Access,
  type CapabilityId,
  type PageId,
} from "@/lib/permissions";

/**
 * Roles configurables de una organización (024). Los base se siembran por
 * organización la primera vez que se necesitan (idempotente); el acceso
 * efectivo de un miembro sale de SU rol, con un caché corto en memoria que se
 * invalida al editar.
 */

type Row = typeof schema.roleDefinition.$inferSelect;

type RoleDto = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  builtin: boolean;
  locked: boolean;
  capabilities: CapabilityId[];
  pages: PageId[];
  memberCount: number;
};

const clean = <T extends string>(v: unknown, allowed: readonly string[], drop: readonly string[] = []): T[] =>
  [...new Set(Array.isArray(v) ? v : [])].filter((x): x is T => allowed.includes(x as string) && !drop.includes(x as string));

export class RoleError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

const CACHE_MS = 10_000;
const cache = new Map<string, { at: number; access: Access }>();
const invalidateRoleCache = () => cache.clear();

/** Siembra los roles base que falten en esta organización. */
async function ensureOrgRoles(organizationId: string): Promise<void> {
  const db = getDb();
  const have = new Set(
    (await db.select({ key: schema.roleDefinition.key }).from(schema.roleDefinition).where(eq(schema.roleDefinition.organizationId, organizationId))).map((r) => r.key)
  );
  const missing = BUILTIN_ROLES.filter((r) => !have.has(r.key));
  if (missing.length === 0) return;
  await db
    .insert(schema.roleDefinition)
    .values(
      missing.map((r) => ({
        id: newId("roleDefinition"),
        organizationId,
        key: r.key,
        name: r.name,
        description: r.description,
        builtin: true,
        capabilities: r.capabilities,
        pages: r.pages,
      }))
    )
    .onConflictDoNothing();
}

/** Acceso efectivo de una sesión (owner/admin: todo; el resto, según su rol). */
export async function getAccess(session: {
  organizationId: string;
  userId: string;
  role: string;
  /** Si la sesión ya trae su rol asignado (viene de la membresía) no se vuelve a consultar. */
  roleId?: string | null;
}): Promise<Access> {
  if (session.role === "owner" || session.role === "admin") return accessFromDefinition(session.role, null);
  const db = getDb();
  const m =
    session.roleId !== undefined
      ? { roleId: session.roleId }
      : (
          await db
            .select({ roleId: schema.member.roleId })
            .from(schema.member)
            .where(and(eq(schema.member.organizationId, session.organizationId), eq(schema.member.userId, session.userId)))
            .limit(1)
        )[0];
  const cacheKey = `${session.organizationId}:${m?.roleId ?? "member"}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.access;
  await ensureOrgRoles(session.organizationId);
  const def = (
    await db
      .select()
      .from(schema.roleDefinition)
      .where(
        m?.roleId
          ? and(eq(schema.roleDefinition.organizationId, session.organizationId), eq(schema.roleDefinition.id, m.roleId))
          : and(eq(schema.roleDefinition.organizationId, session.organizationId), eq(schema.roleDefinition.key, "member"))
      )
      .limit(1)
  )[0];
  const access = accessFromDefinition(session.role, def ?? null);
  cache.set(cacheKey, { at: Date.now(), access });
  return access;
}

export async function listRoles(organizationId: string): Promise<RoleDto[]> {
  await ensureOrgRoles(organizationId);
  const db = getDb();
  const rows = await db.select().from(schema.roleDefinition).where(eq(schema.roleDefinition.organizationId, organizationId));
  const members = await db
    .select({ role: schema.member.role, roleId: schema.member.roleId })
    .from(schema.member)
    .where(eq(schema.member.organizationId, organizationId));
  const order = BUILTIN_ROLES.map((r) => r.key as string);
  const byKey = new Map(rows.map((r) => [r.key, r] as const));
  const countFor = (r: Row) =>
    members.filter((m) =>
      r.key === "owner" ? m.role === "owner" : r.key === "admin" ? m.role === "admin" : m.roleId === r.id || (r.key === "member" && m.role === "member" && !m.roleId)
    ).length;
  const sorted = [...rows].sort((a, b) => {
    const ia = order.indexOf(a.key);
    const ib = order.indexOf(b.key);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.createdAt.getTime() - b.createdAt.getTime();
  });
  void byKey;
  return sorted.map((r) => toDto(r, countFor(r)));
}

function toDto(r: Row, memberCount: number): RoleDto {
  const locked = r.key === "owner" || r.key === "admin";
  return {
    id: r.id,
    key: r.key,
    name: r.name,
    description: r.description,
    builtin: r.builtin,
    locked,
    capabilities: locked ? [...CAPABILITY_IDS] : clean<CapabilityId>(r.capabilities, CAPABILITY_IDS),
    pages: locked ? [...PAGE_IDS] : clean<PageId>(r.pages, PAGE_IDS, RESERVED_PAGE_IDS),
    memberCount,
  };
}

export async function createRole(
  organizationId: string,
  input: { name: string; description?: string | null; capabilities?: string[]; pages?: string[] }
): Promise<RoleDto> {
  await ensureOrgRoles(organizationId);
  const id = newId("roleDefinition");
  const db = getDb();
  const [row] = await db
    .insert(schema.roleDefinition)
    .values({
      id,
      organizationId,
      key: `custom_${id}`,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      builtin: false,
      capabilities: clean(input.capabilities ?? [], CAPABILITY_IDS),
      pages: clean(input.pages ?? [], PAGE_IDS, RESERVED_PAGE_IDS),
    })
    .returning();
  invalidateRoleCache();
  return toDto(row!, 0);
}

export async function duplicateRole(organizationId: string, roleId: string): Promise<RoleDto | null> {
  const src = (await listRoles(organizationId)).find((r) => r.id === roleId);
  if (!src) return null;
  return createRole(organizationId, {
    name: `${src.name} (copia)`,
    description: src.description,
    // Duplicar owner/admin no da accesos reservados: las capacidades se copian, las páginas reservadas se limpian.
    capabilities: src.capabilities,
    pages: src.pages,
  });
}

async function getRow(organizationId: string, roleId: string): Promise<Row | null> {
  return (
    (
      await getDb()
        .select()
        .from(schema.roleDefinition)
        .where(and(eq(schema.roleDefinition.organizationId, organizationId), eq(schema.roleDefinition.id, roleId)))
        .limit(1)
    )[0] ?? null
  );
}

export async function updateRole(
  organizationId: string,
  roleId: string,
  patch: { name?: string; description?: string | null; capabilities?: string[]; pages?: string[] }
): Promise<{ before: RoleDto; after: RoleDto } | null> {
  const row = await getRow(organizationId, roleId);
  if (!row) return null;
  if (row.key === "owner" || row.key === "admin") throw new RoleError(403, "El rol de Propietario y el de Administrador no se editan.");
  const before = toDto(row, 0);
  const set: Partial<typeof schema.roleDefinition.$inferInsert> = { updatedAt: new Date() };
  if (patch.name !== undefined) set.name = patch.name.trim();
  if (patch.description !== undefined) set.description = patch.description?.trim() || null;
  if (patch.capabilities !== undefined) set.capabilities = clean(patch.capabilities, CAPABILITY_IDS);
  if (patch.pages !== undefined) set.pages = clean(patch.pages, PAGE_IDS, RESERVED_PAGE_IDS);
  const [updated] = await getDb().update(schema.roleDefinition).set(set).where(eq(schema.roleDefinition.id, roleId)).returning();
  invalidateRoleCache();
  return { before, after: toDto(updated!, 0) };
}

export async function deleteRole(organizationId: string, roleId: string): Promise<RoleDto | null> {
  const row = await getRow(organizationId, roleId);
  if (!row) return null;
  if (row.builtin) throw new RoleError(403, "Los roles base no se eliminan (puedes editarlos).");
  const inUse = await getDb()
    .select({ id: schema.member.id })
    .from(schema.member)
    .where(and(eq(schema.member.organizationId, organizationId), eq(schema.member.roleId, roleId)));
  if (inUse.length > 0) {
    throw new RoleError(409, `Hay ${inUse.length} persona(s) con este rol. Cámbialas de rol antes de eliminarlo.`);
  }
  await getDb().delete(schema.roleDefinition).where(eq(schema.roleDefinition.id, roleId));
  invalidateRoleCache();
  return toDto(row, 0);
}

/**
 * Asigna un rol a un miembro (un solo rol por persona). Protecciones: el
 * propietario no se toca ni se asigna; «Administrador» solo lo da el
 * propietario; nadie se quita a sí mismo el acceso a Roles.
 */
export async function assignRole(
  actor: { userId: string; role: string; organizationId: string },
  memberId: string,
  roleId: string
): Promise<{ memberName: string | null; before: string; after: string }> {
  const db = getDb();
  const org = actor.organizationId;
  await ensureOrgRoles(org);
  const target = (
    await db
      .select({ member: schema.member, name: schema.user.name })
      .from(schema.member)
      .innerJoin(schema.user, eq(schema.member.userId, schema.user.id))
      .where(and(eq(schema.member.organizationId, org), eq(schema.member.id, memberId)))
      .limit(1)
  )[0];
  if (!target) throw new RoleError(404, "Miembro no encontrado");
  if (target.member.role === "owner") throw new RoleError(403, "El rol del propietario no se cambia.");
  const def = await getRow(org, roleId);
  if (!def) throw new RoleError(404, "Rol no encontrado");
  if (target.member.userId === actor.userId && def.key !== "admin") {
    throw new RoleError(409, "No puedes quitarte a ti mismo el acceso a Roles y permisos.");
  }

  if (def.key === "owner") throw new RoleError(403, "El rol de Propietario no se asigna.");
  if (def.key === "admin" && actor.role !== "owner") throw new RoleError(403, "Solo el propietario puede nombrar administradores.");
  if (target.member.role === "admin" && actor.role !== "owner") throw new RoleError(403, "Solo el propietario cambia a un administrador.");
  const beforeDef = target.member.roleId ? await getRow(org, target.member.roleId) : null;
  const beforeName = beforeDef?.name ?? (target.member.role === "admin" ? "Administrador" : "Agente");
  await db
    .update(schema.member)
    .set(def.key === "admin" ? { role: "admin", roleId: null } : { role: "member", roleId: def.id })
    .where(eq(schema.member.id, memberId));
  invalidateRoleCache();
  return { memberName: target.name, before: beforeName, after: def.name };
}

/** ¿Puede esta sesión hacer esta acción? (para comprobaciones dentro de un handler) */
export async function can(
  session: { organizationId: string; userId: string; role: string },
  capability: CapabilityId
): Promise<boolean> {
  return (await getAccess(session)).capabilities.has(capability);
}
