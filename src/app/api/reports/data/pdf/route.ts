import { apiError, withPage } from "@/lib/api";
import { buildDataReport, isReportType } from "@/server/reports/data";
import { buildDataReportPdf } from "@/server/reports/data-pdf";
import { userDisplayName } from "@/server/reports/http";

export const dynamic = "force-dynamic";

/** El mismo reporte de datos, descargado como PDF con la marca del negocio. */
export const GET = withPage("reports", async (session, req: Request) => {
  const url = new URL(req.url);
  const type = url.searchParams.get("type");
  if (!isReportType(type)) return apiError(422, "invalid", "Tipo de reporte inválido");
  const report = await buildDataReport(session.organizationId, type, url.searchParams.get("from") ?? "", url.searchParams.get("to") ?? "", {
    professionalId: url.searchParams.get("professionalId") || undefined,
    status: url.searchParams.get("status") || undefined,
  });
  if (!report) return apiError(422, "invalid", "Periodo inválido");
  const { pdf, filename } = await buildDataReportPdf(session.organizationId, report, await userDisplayName(session.userId));
  return new Response(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
});
