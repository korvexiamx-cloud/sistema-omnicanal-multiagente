import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { logAudit } from "@/server/audit/log";
import { mergeContacts } from "@/server/contact-merge";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ duplicateId: z.string().min(1) });

type Params = { params: Promise<{ id: string }> };

/**
 * Fusión manual: el contacto de la URL es el PRINCIPAL; `duplicateId` se
 * absorbe en él y se elimina. Solo propietario/admin.
 */
export const POST = withCapability("contacts_edit", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;

  const result = await mergeContacts(session.organizationId, id, body.data.duplicateId);
  if (!result.ok) {
    return apiError(result.code === "not_found" ? 404 : 422, result.code, result.message);
  }
  await logAudit({
    organizationId: session.organizationId,
    actor: { userId: session.userId },
    action: "contact.merge",
    entityType: "contact",
    entityId: id,
    metadata: { duplicateId: body.data.duplicateId, movedMessages: result.movedMessages },
  });
  return Response.json({ merged: true, movedMessages: result.movedMessages });
});
