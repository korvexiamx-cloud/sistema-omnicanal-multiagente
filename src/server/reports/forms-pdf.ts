import { ENTRY_STATUS_LABEL, pdfBlockForField } from "@/lib/report-forms";
import type { EntryDto } from "@/server/reports/forms";
import { getSettings } from "@/server/agenda/settings";
import { buildDocumentPdf, loadOrgPdfBrand, type PdfBlock } from "@/server/reports/pdf";

const fmtDate = (iso: string, tz: string) =>
  new Date(iso).toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric", timeZone: tz });

export function slugify(s: string): string {
  return (
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "informe"
  );
}

/** El informe como documento entregable: marca del negocio, datos, campos llenados y firmas. */
export async function buildEntryPdf(
  organizationId: string,
  entry: EntryDto
): Promise<{ pdf: Buffer; filename: string }> {
  // Las fechas del documento van en la zona horaria del negocio (Ajustes → Agenda).
  const tz = (await getSettings(organizationId).catch(() => null))?.timezone || "America/Mexico_City";
  const brand = await loadOrgPdfBrand(organizationId);

  const blocks: PdfBlock[] = [];
  for (const f of entry.fields) {
    blocks.push(pdfBlockForField(f, entry.values[f.id]) as PdfBlock);
  }

  const pdf = buildDocumentPdf({
    orgName: brand.orgName,
    orgLine: brand.orgLine,
    logo: brand.logo,
    accent: brand.accent,
    tag: entry.folio,
    tagSub: `Emitido el ${fmtDate(new Date().toISOString(), tz)}`,
    title: entry.templateName,
    subtitle: entry.title,
    status: { label: ENTRY_STATUS_LABEL[entry.status], tone: entry.status === "final" ? "ok" : entry.status === "borrador" ? "warn" : "muted" },
    meta: [
      { label: "Folio", value: entry.folio },
      { label: "Fecha del informe", value: fmtDate(entry.createdAt, tz) },
      { label: "Elaboró", value: entry.authorName },
      { label: "Última actualización", value: fmtDate(entry.updatedAt, tz) },
      ...(entry.contact
        ? [
            { label: "Cliente / contacto", value: entry.contact.name },
            { label: "Teléfono", value: entry.contact.phone ?? "—" },
          ]
        : []),
    ],
    blocks,
    signatures: [
      { label: "Elaboró", name: entry.authorName },
      { label: entry.contact ? "Recibí / Conforme" : "Revisó", name: entry.contact?.name },
    ],
    footer: `${entry.folio} · ${entry.templateName}`,
  });

  return { pdf, filename: `${entry.folio}-${slugify(entry.templateName)}.pdf` };
}
