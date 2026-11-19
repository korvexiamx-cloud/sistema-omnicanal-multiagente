import { apiError, withPage } from "@/lib/api";
import { isChannel, type Channel } from "@/lib/channels";
import { catalogDisabledResponse, catalogEnabled } from "@/server/catalog/flag";
import { CatalogSendError } from "@/server/catalog/manual-send";
import { previewCatalogItem } from "@/server/inbox/send-preview";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Cómo se vería este artículo al mandarlo, desde la pantalla del Catálogo (no hay conversación): el MISMO texto y los
 * mismos archivos que el envío del agente y de la Bandeja, por el canal que se pida (WhatsApp por omisión). No envía nada.
 */
export const GET = withPage("catalog", async (session, req: Request, ctx: Params) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const { id } = await ctx.params;
  const asked = new URL(req.url).searchParams.get("channel") ?? "whatsapp";
  const channel: Channel = isChannel(asked) ? asked : "whatsapp";
  try {
    const preview = await previewCatalogItem({
      organizationId: session.organizationId,
      channel,
      itemId: id,
      filesFrom: "catalog",
    });
    return Response.json({ preview });
  } catch (err) {
    if (err instanceof CatalogSendError) return apiError(err.status, "not_found", err.message);
    throw err;
  }
});
