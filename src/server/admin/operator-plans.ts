import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { listBillingPlans, type BillingPlan } from "@/server/admin/clients";

/** Organización donde viven los planes del operador: la primera del súper-admin de la instancia. */
export async function getPlansOrganizationId(): Promise<string | null> {
  const db = getDb();
  const flagged = await db
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(eq(schema.user.isSuperAdmin, true))
    .orderBy(asc(schema.user.createdAt))
    .limit(1);
  let userId = flagged[0]?.id;
  if (!userId) {
    const first = (process.env.SUPERADMIN_EMAILS ?? "").split(",")[0]?.trim().toLowerCase();
    if (first) {
      const [row] = await db.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.email, first)).limit(1);
      userId = row?.id;
    }
  }
  if (!userId) return null;
  const [m] = await db
    .select({ organizationId: schema.member.organizationId })
    .from(schema.member)
    .where(eq(schema.member.userId, userId))
    .limit(1);
  return m?.organizationId ?? null;
}

/** Planes del operador (los que ofrece a sus clientes). Vacío si todavía no hay súper-admin con organización. */
export async function listOperatorPlans(): Promise<BillingPlan[]> {
  const orgId = await getPlansOrganizationId();
  return orgId ? listBillingPlans(orgId) : [];
}
