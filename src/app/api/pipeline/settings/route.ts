import { eq } from "drizzle-orm";
import { z } from "zod";
import { parseBody, withAuth, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Opciones del pipeline que cada negocio ajusta a su flujo. */
export const GET = withAuth(async (session) => {
  const rows = await getDb()
    .select({ autoAdvanceStage: schema.organization.autoAdvanceStage })
    .from(schema.organization)
    .where(eq(schema.organization.id, session.organizationId))
    .limit(1);
  return Response.json({ autoAdvanceStage: rows[0]?.autoAdvanceStage ?? true });
});

const bodySchema = z.object({ autoAdvanceStage: z.boolean() });

export const PUT = withCapability("pipeline_edit", async (session, req: Request) => {
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  await getDb()
    .update(schema.organization)
    .set({ autoAdvanceStage: body.data.autoAdvanceStage })
    .where(eq(schema.organization.id, session.organizationId));
  return Response.json({ autoAdvanceStage: body.data.autoAdvanceStage });
});
