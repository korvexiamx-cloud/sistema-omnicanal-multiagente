import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  BulkMessageError,
  createAndRunCampaign,
} from "@/server/bulk-messages/service";
import {
  mensajeriaMasivaDisabledResponse,
  mensajeriaMasivaEnabled,
} from "@/server/bulk-messages/flag";

export const dynamic = "force-dynamic";

/** Solo el propietario o un administrador puede mandar (o ver) campañas masivas. */
export const GET = withPage("bulk-messages", async (session) => {
  if (!mensajeriaMasivaEnabled()) return mensajeriaMasivaDisabledResponse();
  const db = getDb();
  const rows = await db
    .select({ campaign: schema.bulkMessageCampaign, templateName: schema.template.name })
    .from(schema.bulkMessageCampaign)
    .innerJoin(schema.template, eq(schema.template.id, schema.bulkMessageCampaign.templateId))
    .where(scoped(schema.bulkMessageCampaign.organizationId, session.organizationId))
    .orderBy(desc(schema.bulkMessageCampaign.createdAt))
    .limit(50);

  return Response.json({
    campaigns: rows.map(({ campaign: c, templateName }) => ({
      id: c.id,
      name: c.name,
      templateName,
      status: c.status,
      total: c.totalCount,
      sent: c.sentCount,
      failed: c.failedCount,
      skipped: c.skippedCount,
      createdAt: c.createdAt.toISOString(),
      finishedAt: c.finishedAt?.toISOString() ?? null,
    })),
  });
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  templateId: z.string().min(1),
  contactIds: z.array(z.string().min(1)).max(2000).optional(),
  stageNames: z.array(z.string().min(1)).max(50).optional(),
  variables: z.array(z.string().trim().max(500)).max(10).optional(),
});

export const POST = withCapability("bulk_messages", async (session, req: Request) => {
  if (!mensajeriaMasivaEnabled()) return mensajeriaMasivaDisabledResponse();
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  if (!body.data.contactIds?.length && !body.data.stageNames?.length) {
    return apiError(422, "no_recipients", "Selecciona al menos un contacto o una etapa");
  }

  try {
    const { campaignId } = await createAndRunCampaign({
      organizationId: session.organizationId,
      createdByUserId: session.userId,
      templateId: body.data.templateId,
      name: body.data.name,
      contactIds: body.data.contactIds,
      stageNames: body.data.stageNames,
      variables: body.data.variables,
    });
    return Response.json({ campaignId }, { status: 201 });
  } catch (err) {
    if (err instanceof BulkMessageError) {
      const status = err.code === "not_found" ? 404 : 422;
      return apiError(status, err.code, err.message);
    }
    throw err;
  }
});
