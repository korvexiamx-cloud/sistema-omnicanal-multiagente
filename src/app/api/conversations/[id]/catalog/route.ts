import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { catalogDisabledResponse, catalogEnabled } from "@/server/catalog/flag";
import { CatalogSendError, sendCatalogItemManually } from "@/server/catalog/manual-send";
import { getViewer } from "@/server/inbox/access";
import { getConversation } from "@/server/inbox/queries";
import { SendError } from "@/server/inbox/send";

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

const bodySchema = z.object({
  itemId: z.string().min(1),
  note: z.string().trim().max(500).nullish(),
});

/** Manda a mano un artículo del Catálogo (ficha + fotos/video) por esta conversación. */
export const POST = withCapability("messages", async (session, req: Request, ctx: Params) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const { id } = await ctx.params;
  const conv = await getConversation(session.organizationId, id, await getViewer(session));
  if (!conv) return apiError(404, "not_found", "Conversación no encontrada");
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;

  try {
    const result = await sendCatalogItemManually({
      conversationId: id,
      organizationId: session.organizationId,
      userId: session.userId,
      itemId: body.data.itemId,
      note: body.data.note ?? null,
    });
    return Response.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof CatalogSendError) return apiError(err.status, "not_found", err.message);
    if (err instanceof SendError) return apiError(SEND_ERROR_STATUS[err.code], err.code, err.message);
    throw err;
  }
});
