import { eq } from "drizzle-orm";
import { z } from "zod";
import { parseBody, withCapability, withPage } from "@/lib/api";
import { getDb, schema } from "@/lib/db";

export const dynamic = "force-dynamic";

/** ¿El agente de IA puede registrar tickets en este negocio? (apagado por defecto) */
export const GET = withPage("tickets", async (session) => {
  const rows = await getDb()
    .select({ ai: schema.organization.aiTicketsEnabled })
    .from(schema.organization)
    .where(eq(schema.organization.id, session.organizationId))
    .limit(1);
  return Response.json({ aiTicketsEnabled: rows[0]?.ai ?? false });
});

const bodySchema = z.object({ aiTicketsEnabled: z.boolean() });

export const PUT = withCapability("agent_catalog", async (session, req: Request) => {
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  await getDb()
    .update(schema.organization)
    .set({ aiTicketsEnabled: body.data.aiTicketsEnabled })
    .where(eq(schema.organization.id, session.organizationId));
  return Response.json({ aiTicketsEnabled: body.data.aiTicketsEnabled });
});
