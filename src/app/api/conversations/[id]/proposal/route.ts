import { eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { DEFAULT_PROPOSAL, proposalTemplateSchema, type ProposalTemplate } from "@/lib/proposal";
import { getAccess } from "@/server/roles/service";
import { getViewer } from "@/server/inbox/access";
import { getConversation } from "@/server/inbox/queries";
import { SendError, sendMediaMessage } from "@/server/inbox/send";
import { buildProposalPdf } from "@/server/proposal/proposal-pdf";

import { agentCondition } from "@/server/agents/resolve";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const SEND_ERROR_STATUS: Record<SendError["code"], number> = {
  sandbox_violation: 403,
  contact_blocked: 409,
  not_connected: 409,
  reconnect_required: 409,
  window_closed: 409,
  meta_error: 422,
  meta_unavailable: 503,
  upload_failed: 502,
};

async function loadTemplate(organizationId: string): Promise<ProposalTemplate> {
  const rows = await getDb()
    .select({ t: schema.agentProfile.proposalTemplate })
    .from(schema.agentProfile)
    .where(agentCondition(organizationId))
    .limit(1);
  const parsed = proposalTemplateSchema.safeParse(rows[0]?.t);
  return parsed.success ? parsed.data : DEFAULT_PROPOSAL;
}

function slug(s: string): string {
  return (
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "cliente"
  );
}

/** Plantilla guardada del negocio (o la de ejemplo) + monto del lead si existe. */
export const GET = withAuth(async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const conv = await getConversation(session.organizationId, id, await getViewer(session));
  if (!conv) return apiError(404, "not_found", "Conversación no encontrada");
  const template = await loadTemplate(session.organizationId);
  const lead = await getDb()
    .select({ amountCents: schema.lead.amountCents, currency: schema.lead.currency })
    .from(schema.lead)
    .where(eq(schema.lead.contactId, conv.contact.id))
    .limit(1)
    .then((r) => r[0]);
  return Response.json({
    template,
    leadAmountCents: lead?.amountCents ?? null,
    leadCurrency: lead?.currency ?? null,
    canSaveTemplate: (await getAccess(session)).capabilities.has("agent_catalog"),
  });
});

const bodySchema = z.object({
  template: proposalTemplateSchema,
  /** "download" devuelve el PDF; "send" lo manda por la conversación. */
  mode: z.enum(["download", "send"]),
  /** Guarda esta versión como plantilla del negocio (solo propietario/admin). */
  saveAsTemplate: z.boolean().optional(),
});

export const POST = withCapability("messages", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const conv = await getConversation(session.organizationId, id, await getViewer(session));
  if (!conv) return apiError(404, "not_found", "Conversación no encontrada");

  const db = getDb();
  if (body.data.saveAsTemplate) {
    if (!(await getAccess(session)).capabilities.has("agent_catalog")) {
      return apiError(403, "forbidden", "Tu rol no puede cambiar la plantilla");
    }
    await db
      .update(schema.agentProfile)
      .set({ proposalTemplate: body.data.template })
      .where(agentCondition(session.organizationId));
  }

  const org = await db
    .select({ name: schema.organization.name })
    .from(schema.organization)
    .where(eq(schema.organization.id, session.organizationId))
    .limit(1)
    .then((r) => r[0]);
  const issuerName = org?.name ?? "Propuesta";
  const clientName = conv.contact.name ?? "Cliente";
  const pdf = buildProposalPdf({
    issuerName,
    clientName,
    issuedAt: new Date(),
    template: body.data.template,
  });
  const fileName = `propuesta-${slug(issuerName)}-${slug(clientName)}.pdf`;

  if (body.data.mode === "download") {
    return new Response(new Uint8Array(pdf), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="${fileName}"`,
        "cache-control": "no-store",
      },
    });
  }

  try {
    const result = await sendMediaMessage({
      sentByUserId: session.userId,
      conversationId: id,
      organizationId: session.organizationId,
      file: { data: pdf, mimeType: "application/pdf", fileName },
      caption: `${body.data.template.title} — ${issuerName}`,
    });
    return Response.json({ sent: true, messageId: result.messageId }, { status: 201 });
  } catch (err) {
    if (err instanceof SendError) {
      return apiError(SEND_ERROR_STATUS[err.code], err.code, err.message);
    }
    throw err;
  }
});
