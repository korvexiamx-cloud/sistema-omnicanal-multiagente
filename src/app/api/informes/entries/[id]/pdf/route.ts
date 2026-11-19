import { apiError, withPage } from "@/lib/api";
import { getEntry } from "@/server/reports/forms";
import { buildEntryPdf } from "@/server/reports/forms-pdf";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** El informe como PDF con la marca del negocio, listo para entregar al cliente. */
export const GET = withPage("informes", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const entry = await getEntry(session.organizationId, id);
  if (!entry) return apiError(404, "not_found", "Informe no encontrado");
  const { pdf, filename } = await buildEntryPdf(session.organizationId, entry);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
});
