import { eq } from "drizzle-orm";
import { apiError, withPage } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  mensajeriaMasivaDisabledResponse,
  mensajeriaMasivaEnabled,
} from "@/server/bulk-messages/flag";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Estado de una campaña + el detalle por destinatario (para la pantalla de progreso). */
export const GET = withPage("bulk-messages", async (session, _req: Request, ctx: Params) => {
  if (!mensajeriaMasivaEnabled()) return mensajeriaMasivaDisabledResponse();
  const { id } = await ctx.params;
  const db = getDb();

  const campaigns = await db
    .select({ campaign: schema.bulkMessageCampaign, templateName: schema.template.name })
    .from(schema.bulkMessageCampaign)
    .innerJoin(schema.template, eq(schema.template.id, schema.bulkMessageCampaign.templateId))
    .where(
      scoped(
        schema.bulkMessageCampaign.organizationId,
        session.organizationId,
        eq(schema.bulkMessageCampaign.id, id)
      )
    )
    .limit(1);
  const row = campaigns[0];
  if (!row) return apiError(404, "not_found", "Campaña no encontrada");

  const recipients = await db
    .select({ recipient: schema.bulkMessageRecipient, contactName: schema.contact.name })
    .from(schema.bulkMessageRecipient)
    .innerJoin(schema.contact, eq(schema.contact.id, schema.bulkMessageRecipient.contactId))
    .where(eq(schema.bulkMessageRecipient.campaignId, id));

  return Response.json({
    campaign: {
      id: row.campaign.id,
      name: row.campaign.name,
      templateName: row.templateName,
      status: row.campaign.status,
      total: row.campaign.totalCount,
      sent: row.campaign.sentCount,
      failed: row.campaign.failedCount,
      skipped: row.campaign.skippedCount,
      createdAt: row.campaign.createdAt.toISOString(),
      finishedAt: row.campaign.finishedAt?.toISOString() ?? null,
    },
    recipients: recipients.map(({ recipient: r, contactName }) => ({
      id: r.id,
      contactName,
      status: r.status,
      errorMessage: r.errorMessage,
      sentAt: r.sentAt?.toISOString() ?? null,
    })),
  });
});
