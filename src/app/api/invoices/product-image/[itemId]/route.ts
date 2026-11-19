import { apiError, withPage } from "@/lib/api";
import { catalogEnabled } from "@/server/catalog/flag";
import { catalogPrimaryImage } from "@/server/invoices/product-image";
import { readMediaFile } from "@/server/whatsapp/media";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ itemId: string }> };

/**
 * La foto principal de un artículo del Catálogo, para la línea del documento que lo usa. Basta la página de
 * Facturador (la del Catálogo puede no estar en el rol de quien emite).
 */
export const GET = withPage("invoicing", async (session, _req: Request, ctx: Params) => {
  if (!catalogEnabled()) return apiError(404, "not_found", "Sin imagen");
  const { itemId } = await ctx.params;
  const img = await catalogPrimaryImage(session.organizationId, itemId);
  if (!img) return apiError(404, "not_found", "Sin imagen");
  try {
    const buf = await readMediaFile(session.organizationId, img.assetId);
    return new Response(new Uint8Array(buf), {
      headers: { "content-type": img.mime, "x-content-type-options": "nosniff", "cache-control": "private, max-age=300" },
    });
  } catch {
    return apiError(404, "not_found", "Sin imagen");
  }
});
