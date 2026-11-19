import { eq } from "drizzle-orm";
import { withManager } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { listPayablePlans } from "@/server/admin/payment-portal";

export const dynamic = "force-dynamic";

/** Planes que el proveedor habilitó para pagar en línea desde "Mi plan". Con plan vitalicio no hay nada que ofrecer. */
export const GET = withManager(async (session) => {
  const [org] = await getDb()
    .select({ billingCycle: schema.organization.billingCycle })
    .from(schema.organization)
    .where(eq(schema.organization.id, session.organizationId))
    .limit(1);
  if (org?.billingCycle === "vitalicio") return Response.json({ plans: [] });
  return Response.json({ plans: await listPayablePlans(session.organizationId) });
}, { allowLocked: true });
