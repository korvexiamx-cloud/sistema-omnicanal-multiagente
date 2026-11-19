import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { catalogDisabledResponse, catalogEnabled } from "@/server/catalog/flag";
import { CatalogSendError } from "@/server/catalog/manual-send";
import { getViewer } from "@/server/inbox/access";
import { getConversation } from "@/server/inbox/queries";
import { previewCatalogItem } from "@/server/inbox/send-preview";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  itemId: z.string().min(1),
  note: z.string().trim().max(500).nullish(),
});

/** Cómo se vería para el cliente un artículo del Catálogo, ANTES de mandarlo (no envía nada). */
export const POST = withCapability("messages", async (session, req: Request, ctx: Params) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const { id } = await ctx.params;
  const conv = await getConversation(session.organizationId, id, await getViewer(session));
  if (!conv) return apiError(404, "not_found", "Conversación no encontrada");
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  try {
    const preview = await previewCatalogItem({
      organizationId: session.organizationId,
      channel: conv.conversation.channel,
      itemId: body.data.itemId,
      note: body.data.note ?? null,
    });
    return Response.json({ preview });
  } catch (err) {
    if (err instanceof CatalogSendError) return apiError(err.status, "not_found", err.message);
    throw err;
  }
});
