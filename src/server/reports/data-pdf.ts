import { getSettings } from "@/server/agenda/settings";
import { buildDocumentPdf, loadOrgPdfBrand, type PdfBlock } from "@/server/reports/pdf";
import type { DataReport } from "@/server/reports/data";
import { slugify } from "@/server/reports/forms-pdf";

/** El reporte de datos como PDF con la marca del negocio. */
export async function buildDataReportPdf(
  organizationId: string,
  report: DataReport,
  generatedBy: string
): Promise<{ pdf: Buffer; filename: string }> {
  const brand = await loadOrgPdfBrand(organizationId);
  const tz = (await getSettings(organizationId).catch(() => null))?.timezone || "America/Mexico_City";
  const now = new Date();

  const blocks: PdfBlock[] = [{ kind: "summary", items: report.summary.slice(0, 4) }];
  // Más de 4 cifras (p. ej. varias monedas): el resto va en otra fila de resumen.
  for (let i = 4; i < report.summary.length; i += 4) blocks.push({ kind: "summary", items: report.summary.slice(i, i + 4) });
  for (const s of report.sections) {
    blocks.push({ kind: "heading", text: s.heading });
    blocks.push({ kind: "table", headers: s.headers, rows: s.rows, weights: s.weights, align: s.align });
    if (s.note) blocks.push({ kind: "note", text: s.note });
  }

  const pdf = buildDocumentPdf({
    orgName: brand.orgName,
    logo: brand.logo,
    accent: brand.accent,
    tag: "Reporte",
    tagSub: `Generado el ${now.toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric", timeZone: tz })}`,
    title: report.title,
    subtitle: report.subtitle,
    meta: [
      { label: "Periodo", value: report.subtitle },
      { label: "Generado por", value: generatedBy },
    ],
    blocks,
    footer: report.title,
  });
  return { pdf, filename: `${slugify(report.title)}-${report.from}-a-${report.to}.pdf` };
}
