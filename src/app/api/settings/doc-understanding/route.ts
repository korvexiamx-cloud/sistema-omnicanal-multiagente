import { eq } from "drizzle-orm";
import { z } from "zod";
import { parseBody, withCapability, withPage } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

export const dynamic = "force-dynamic";

/** ¿El sistema lee (sin IA) los archivos que manda el cliente? Encendido por defecto; este es el interruptor. */
export const GET = withPage("agent", async (session) => {
  const rows = await getDb()
    .select({ on: schema.organization.docUnderstandingEnabled })
    .from(schema.organization)
    .where(eq(schema.organization.id, session.organizationId))
    .limit(1);
  return Response.json({ enabled: rows[0]?.on ?? true });
});

const bodySchema = z.object({ enabled: z.boolean() });

export const PUT = withCapability("agent_catalog", async (session, req: Request) => {
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  await getDb()
    .update(schema.organization)
    .set({ docUnderstandingEnabled: body.data.enabled })
    .where(scoped(schema.organization.id, session.organizationId));
  return Response.json({ enabled: body.data.enabled });
});
