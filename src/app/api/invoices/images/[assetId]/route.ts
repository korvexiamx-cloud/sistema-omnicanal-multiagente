import { apiError, withPage } from "@/lib/api";
import { readInvoiceImage } from "@/server/invoices/images";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ assetId: string }> };

/** Una foto de un documento del Facturador (la hoja la pide por aquí). Ruta autenticada: es dato del negocio. */
export const GET = withPage("invoicing", async (session, _req: Request, ctx: Params) => {
  const { assetId } = await ctx.params;
  const data = await readInvoiceImage(session.organizationId, assetId);
  if (!data) return apiError(404, "not_found", "Imagen no encontrada");
  return new Response(new Uint8Array(data), {
    headers: {
      "content-type": "image/jpeg",
      "x-content-type-options": "nosniff",
      "cache-control": "private, max-age=300",
    },
  });
});
