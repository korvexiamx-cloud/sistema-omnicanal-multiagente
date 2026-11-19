import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getAccess } from "@/server/roles/service";

/**
 * Qué páginas del CRM puede ver un miembro del equipo que escribe por el chat (modo staff). Es el MISMO acceso que tiene
 * en la pantalla (Roles y permisos): una consulta interna solo se contesta si su rol ya ve esa sección.
 *
 * Devuelve null cuando la persona no tiene cuenta en el CRM (un perfil de equipo sin usuario): en ese caso no se le
 * entregan datos internos.
 */
export async function staffPageAccess(
  organizationId: string,
  professionalId: string
): Promise<{ full: boolean; pages: ReadonlySet<string> } | null> {
  const db = getDb();
  const pro = await db
    .select({ userId: schema.agendaProfessional.userId })
    .from(schema.agendaProfessional)
    .where(scoped(schema.agendaProfessional.organizationId, organizationId, eq(schema.agendaProfessional.id, professionalId)))
    .limit(1)
    .then((r) => r[0] ?? null);
  if (!pro?.userId) return null;
  const m = await db
    .select({ role: schema.member.role, roleId: schema.member.roleId })
    .from(schema.member)
    .where(scoped(schema.member.organizationId, organizationId, eq(schema.member.userId, pro.userId)))
    .limit(1)
    .then((r) => r[0] ?? null);
  if (!m) return null;
  const access = await getAccess({ organizationId, userId: pro.userId, role: m.role, roleId: m.roleId ?? null });
  return { full: access.full, pages: access.pages };
}
