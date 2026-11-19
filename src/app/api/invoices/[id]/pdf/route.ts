import { apiError, withCapability } from "@/lib/api";
import { invoicePdfFileName, renderInvoicePdf } from "@/lib/invoice-pdf";
import { loadInvoicePdfAssets } from "@/server/invoices/pdf-assets";
import { listInvoices } from "@/server/invoices/service";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** El documento como PDF para descargarlo (el mismo que se manda por el chat con «Enviar PDF»). */
export const GET = withCapability("invoices", async (session, _req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const invoice = (await listInvoices(session.organizationId)).find((i) => i.id === id);
  if (!invoice) return apiError(404, "not_found", "Documento no encontrado");
  const pdf = renderInvoicePdf(invoice, await loadInvoicePdfAssets(session.organizationId, invoice));
  return new Response(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${invoicePdfFileName(invoice)}"`,
      "cache-control": "no-store",
    },
  });
});
