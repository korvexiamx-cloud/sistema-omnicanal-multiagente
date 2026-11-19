import {
  COLORS,
  H,
  MARGIN,
  Page,
  W,
  assemble,
  date,
  money,
  textWidth,
} from "@/server/admin/statement-pdf";
import {
  CYCLE_LABEL,
  EXPORT_POINT,
  PRIVACY_POINTS,
  VAT_LABEL,
  type ProposalTemplate,
} from "@/lib/proposal";

type ProposalPdfData = {
  issuerName: string;
  clientName: string;
  issuedAt: Date;
  template: ProposalTemplate;
};

/** Corta un texto en renglones que quepan en `maxWidth` puntos (respeta saltos de línea). */
export function wrapText(text: string, size: number, maxWidth: number, bold = false): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    if (!paragraph.trim()) {
      lines.push("");
      continue;
    }
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (textWidth(candidate, size, bold) <= maxWidth || !line) {
        line = candidate;
      } else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

/**
 * Propuesta formal en PDF. Pura: recibe todo resuelto y devuelve los bytes.
 * Solo dice lo que la plantilla trae más los puntos de exportación y
 * privacidad (verificados contra el producto); no inventa precio, límites ni
 * condiciones: lo que el negocio maneja aparte va en `conditions` o se omite.
 */
export function buildProposalPdf(data: ProposalPdfData): Buffer {
  const t = data.template;
  const pages: Page[] = [];
  let page = new Page();
  pages.push(page);
  let y = H - MARGIN;
  const bodyW = W - 2 * MARGIN;

  function ensure(space: number) {
    if (y - space < 80) {
      page = new Page();
      pages.push(page);
      y = H - MARGIN;
      page.text(MARGIN, y, `${data.issuerName} — ${t.title} (continuación)`, 9, { color: COLORS.muted });
      y -= 26;
    }
  }
  function heading(label: string) {
    ensure(40);
    y -= 14;
    page.text(MARGIN, y, label.toUpperCase(), 8, { bold: true, color: COLORS.muted });
    y -= 6;
    page.hline(MARGIN, W - MARGIN, y);
    y -= 14;
  }
  function paragraph(text: string, size = 10, color: readonly [number, number, number] = COLORS.ink) {
    for (const line of wrapText(text, size, bodyW)) {
      ensure(16);
      if (line) page.text(MARGIN, y, line, size, { color });
      y -= size + 4;
    }
  }
  function bullets(items: string[]) {
    for (const item of items) {
      const lines = wrapText(item, 10, bodyW - 14);
      lines.forEach((line, i) => {
        ensure(16);
        if (i === 0) page.text(MARGIN, y, "•", 10, { color: COLORS.brand, bold: true });
        page.text(MARGIN + 14, y, line, 10);
        y -= 14;
      });
    }
  }

  // Encabezado
  const bandH = 70;
  page.rect(0, H - bandH, W, bandH, COLORS.dark);
  page.text(MARGIN, H - 42, data.issuerName, 18, { bold: true, color: [1, 1, 1] });
  page.text(W - MARGIN, H - 42, date(data.issuedAt), 10, { color: [0.75, 0.78, 0.85], right: true });
  page.rect(0, H - bandH - 2.5, W, 2.5, COLORS.brand);
  y = H - bandH - 34;
  page.text(MARGIN, y, t.title, 17, { bold: true });
  y -= 18;
  page.text(MARGIN, y, `Preparada para: ${data.clientName}`, 10.5, { color: COLORS.muted });
  y -= 10;

  if (t.intro) {
    y -= 10;
    paragraph(t.intro);
  }

  if (t.includes.length > 0) {
    heading("Qué incluye");
    bullets(t.includes);
  }

  heading("Inversión");
  if (t.amountCents !== null) {
    ensure(40);
    page.text(MARGIN, y, money(t.amountCents, t.currency), 20, { bold: true, color: COLORS.brand });
    const label = [CYCLE_LABEL[t.cycle], VAT_LABEL[t.vat]].filter(Boolean).join(" · ");
    page.text(MARGIN + textWidth(money(t.amountCents, t.currency), 20, true) + 10, y, label, 10, {
      color: COLORS.muted,
    });
    y -= 22;
  } else {
    paragraph("Precio a convenir según el alcance acordado.");
  }

  if (t.conditions.trim()) {
    heading("Condiciones");
    paragraph(t.conditions);
  }
  if (t.includeExport) {
    heading("Exportación de datos");
    paragraph(EXPORT_POINT);
  }
  if (t.includePrivacy) {
    heading("Privacidad y seguridad");
    bullets(PRIVACY_POINTS);
  }

  pages.forEach((pg, i) => {
    pg.hline(MARGIN, W - MARGIN, 64);
    pg.text(
      MARGIN,
      50,
      "Esta propuesta es informativa y no constituye un comprobante fiscal. Los términos finales se confirman con tu asesor.",
      7.5,
      { color: COLORS.muted }
    );
    pg.text(MARGIN, 39, data.issuerName, 7.5, { color: COLORS.muted });
    pg.text(W - MARGIN, 39, `Página ${i + 1} de ${pages.length}`, 7.5, { color: COLORS.muted, right: true });
  });

  return assemble(pages, null);
}
