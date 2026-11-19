import { asc, count, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { FIXED_STAGES } from "@/lib/pipeline-fixed";

type DbTx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/**
 * Siembra el pipeline y el perfil del agente de una organización nueva.
 * Compartida entre el alta automática del primer usuario (abajo) y el alta
 * manual de organizaciones-cliente (`/api/admin/clients`): las dos crean una
 * organización desde cero y ambas necesitan arrancar con lo mismo.
 */
export async function seedOrganizationDefaults(tx: DbTx, organizationId: string) {
  await tx.insert(schema.pipelineStage).values(
    FIXED_STAGES.map((s, i) => ({
      id: newId("stage"),
      organizationId,
      name: s.name,
      position: i,
      kind: s.kind,
      isStaff: s.isStaff,
    }))
  );
  await tx.insert(schema.agentProfile).values({
    id: newId("agentProfile"),
    organizationId,
    isPrimary: true,
  });
}

/**
 * Primer registro de la instancia: crea la organización, deja al usuario como
 * propietario, lo marca súper-admin de la INSTANCIA (igual que Chatwoot: el
 * primer usuario es el admin principal) y siembra pipeline + perfil del
 * agente.
 *
 * Solo actúa si NO existe ninguna organización (las cuentas de equipo las crea
 * el propietario y reciben su membresía explícita). Un advisory lock evita que
 * dos registros simultáneos en instancia vacía creen dos organizaciones —y
 * por tanto dos súper-admins.
 */
export async function onUserCreated(userId: string, userName: string) {
  const db = getDb();
  await db.transaction(async (tx) => {
    // Lock transaccional de "primer arranque" (clave arbitraria fija):
    // dos registros simultáneos en instancia vacía → solo uno crea la org.
    await tx.execute(sql`select pg_advisory_xact_lock(874201)`);
    const [orgs] = await tx
      .select({ n: count() })
      .from(schema.organization);
    if ((orgs?.n ?? 0) > 0) return;

    const orgId = newId("organization");
    await tx.insert(schema.organization).values({
      id: orgId,
      name: userName ? `Negocio de ${userName}` : "Mi negocio",
      slug: "principal",
    });
    await tx.insert(schema.member).values({
      id: newId("member"),
      organizationId: orgId,
      userId,
      role: "owner",
    });
    await tx
      .update(schema.user)
      .set({ isSuperAdmin: true })
      .where(eq(schema.user.id, userId));
    await seedOrganizationDefaults(tx, orgId);
  });
}

/** Organización activa de un usuario (su primera membresía). */
export async function resolveActiveOrganizationId(
  userId: string
): Promise<string | null> {
  return (await resolveMembership(userId))?.organizationId ?? null;
}

export async function resolveMembership(
  userId: string
): Promise<{ organizationId: string; role: string; roleId: string | null; disabledAt: Date | null } | null> {
  const db = getDb();
  const rows = await db
    .select({
      organizationId: schema.member.organizationId,
      role: schema.member.role,
      roleId: schema.member.roleId,
      disabledAt: schema.member.disabledAt,
    })
    .from(schema.member)
    .where(eq(schema.member.userId, userId))
    // Con varias membresías el resultado tiene que ser siempre el mismo: la más antigua.
    .orderBy(asc(schema.member.createdAt), asc(schema.member.id))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * ¿Este usuario trae el flag de súper-admin de INSTANCIA? Se marca solo en
 * `onUserCreated` (el primer usuario de la instancia) — ver también
 * `isSuperAdminEmail` en lib/superadmin.ts para el mecanismo por variable de
 * entorno (promover a alguien más después).
 */
export async function isUserFlaggedSuperAdmin(userId: string): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .select({ isSuperAdmin: schema.user.isSuperAdmin })
    .from(schema.user)
    .where(eq(schema.user.id, userId))
    .limit(1);
  return rows[0]?.isSuperAdmin ?? false;
}
