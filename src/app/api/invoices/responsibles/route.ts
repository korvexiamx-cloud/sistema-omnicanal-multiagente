import { asc, eq } from "drizzle-orm";
import { withPage } from "@/lib/api";
import { getDb, schema } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Miembros del equipo a quienes se puede asignar una cotización o venta. */
export const GET = withPage("invoicing", async (session) => {
  const rows = await getDb()
    .select({ userId: schema.user.id, name: schema.user.name })
    .from(schema.member)
    .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
    .where(eq(schema.member.organizationId, session.organizationId))
    .orderBy(asc(schema.user.name));
  return Response.json({ members: rows });
});
