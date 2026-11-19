import { apiError, withPage } from "@/lib/api";
import { buildDataReport, isReportType } from "@/server/reports/data";

export const dynamic = "force-dynamic";

/** Reporte de datos (citas, ventas, conversaciones, embudo) para un periodo, en JSON. */
export const GET = withPage("reports", async (session, req: Request) => {
  const url = new URL(req.url);
  const type = url.searchParams.get("type");
  if (!isReportType(type)) return apiError(422, "invalid", "Tipo de reporte inválido");
  const report = await buildDataReport(session.organizationId, type, url.searchParams.get("from") ?? "", url.searchParams.get("to") ?? "", {
    professionalId: url.searchParams.get("professionalId") || undefined,
    status: url.searchParams.get("status") || undefined,
  });
  if (!report) return apiError(422, "invalid", "Periodo inválido: usa fechas válidas, 'desde' antes de 'hasta' y máximo 366 días");
  return Response.json({ report });
});
