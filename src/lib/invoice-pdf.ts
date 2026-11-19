import {
  computeTotals,
  INVOICE_DOC_LABEL,
  INVOICE_STATUS_LABEL,
  invoiceFileBase,
  lineTotalCents,
  type InvoiceDto,
} from "@/lib/invoice";
import { formatMoneyCents } from "@/lib/money";
import { hexToRgb, PdfDoc, PDF_PAGE_HEIGHT, PDF_PAGE_WIDTH, wrapText, type PdfJpeg, type Rgb } from "@/lib/pdf-lite";

/**
 * El documento (cotización, recibo o factura) como PDF real, para descargarlo o mandarlo por el chat como archivo. Es
 * el mismo contenido que la hoja de pantalla (`invoice-document.tsx`), en una página A4 con partidas, totales, forma de
 * pago, notas y pie. Las imágenes (logotipo, foto de cada concepto del Catálogo y fotos del documento) llegan ya
 * preparadas en `assets` (ver `server/invoices/pdf-assets.ts`); sin ellas el PDF sale solo con texto.
 */

/** Imágenes ya reducidas a JPEG que el PDF puede incrustar; lo que falta simplemente no se dibuja. */
export type InvoicePdfAssets = {
  logo?: PdfJpeg | null;
  /** Una por concepto, en el mismo orden que `items` (null = ese concepto no tiene foto). */
  items?: (PdfJpeg | null)[];
  images?: PdfJpeg[];
};

/** Tamaño que ocupa una imagen dentro de una caja, sin deformarla ni agrandarla de más. */
function fit(p: PdfJpeg, maxW: number, maxH: number): { w: number; h: number } {
  const k = Math.min(maxW / p.width, maxH / p.height);
  return { w: p.width * k, h: p.height * k };
}

const MARGIN = 46;
const RIGHT = PDF_PAGE_WIDTH - MARGIN;
const BOTTOM = PDF_PAGE_HEIGHT - 60;
const GRAY: Rgb = [100, 100, 100];
const LIGHT: Rgb = [229, 231, 235];

/** «Válida hasta» en una cotización; «Vence» en lo demás. */
export function dueLabel(docType: InvoiceDto["docType"]): string {
  return docType === "cotizacion" ? "Válida hasta" : "Vence";
}

function day(iso: string): string {
  return new Date(iso).toLocaleDateString("es-MX", { day: "2-digit", month: "long", year: "numeric", timeZone: "America/Mexico_City" });
}

export function renderInvoicePdf(inv: InvoiceDto, assets: InvoicePdfAssets = {}): Buffer {
  const doc = new PdfDoc();
  const accent = hexToRgb(inv.issuer.accentColor);
  const money = (c: number) => formatMoneyCents(c, inv.currency) ?? String(c / 100);
  const totals = computeTotals(inv.items, inv.discountCents, inv.taxRateBp);
  let y = MARGIN + 6;

  const ensure = (needed: number) => {
    if (y + needed > BOTTOM) {
      doc.addPage();
      y = MARGIN + 6;
    }
  };

  // ── Encabezado: logotipo y negocio a la izquierda, tipo y número a la derecha
  const iss = inv.issuer;
  let textX = MARGIN;
  let logoBottom = 0;
  if (assets.logo) {
    const f = fit(assets.logo, 110, 54);
    doc.image(doc.addImage(assets.logo), MARGIN, y - 4, f.w, f.h);
    textX = MARGIN + f.w + 12;
    logoBottom = y - 4 + f.h;
  }
  doc.text(textX, y + 8, iss.businessName || "—", { size: 16, bold: true });
  let ly = y + 24;
  for (const line of [
    iss.legalName,
    iss.taxId && `RFC / ID fiscal: ${iss.taxId}`,
    iss.address,
    [iss.phone, iss.email].filter(Boolean).join("  ·  "),
    iss.website,
  ]) {
    if (!line) continue;
    for (const part of wrapText(String(line), 280 - (textX - MARGIN), 9)) {
      doc.text(textX, ly, part, { size: 9, color: GRAY });
      ly += 12;
    }
  }
  doc.text(RIGHT, y + 8, INVOICE_DOC_LABEL[inv.docType].toUpperCase(), { size: 20, bold: true, color: accent, align: "right" });
  doc.text(RIGHT, y + 26, `N.º ${inv.number}`, { size: 11, bold: true, align: "right" });
  doc.text(RIGHT, y + 40, `Fecha: ${day(inv.issueDate)}`, { size: 9, color: GRAY, align: "right" });
  let ry = y + 52;
  if (inv.dueDate) {
    doc.text(RIGHT, ry, `${dueLabel(inv.docType)}: ${day(inv.dueDate)}`, { size: 9, color: GRAY, align: "right" });
    ry += 12;
  }
  doc.text(RIGHT, ry, INVOICE_STATUS_LABEL[inv.status].toUpperCase(), { size: 9, bold: true, color: accent, align: "right" });
  ry += 12;
  y = Math.max(ly, ry, logoBottom) + 14;
  doc.line(MARGIN, y, RIGHT, y, LIGHT, 1);
  y += 18;

  // ── Cliente
  doc.text(MARGIN, y, "CLIENTE", { size: 8, bold: true, color: GRAY });
  y += 14;
  doc.text(MARGIN, y, inv.clientName || "—", { size: 11, bold: true });
  y += 14;
  for (const line of [
    inv.clientTaxId && `RFC / ID fiscal: ${inv.clientTaxId}`,
    inv.clientEmail,
    inv.clientPhone,
    inv.clientAddress,
  ]) {
    if (!line) continue;
    for (const part of wrapText(String(line), RIGHT - MARGIN, 9)) {
      doc.text(MARGIN, y, part, { size: 9, color: GRAY });
      y += 12;
    }
  }
  y += 14;

  // ── Partidas
  const colQty = MARGIN + 292;
  const colUnit = MARGIN + 392;
  const header = () => {
    doc.rect(MARGIN, y - 11, RIGHT - MARGIN, 20, accent);
    doc.text(MARGIN + 8, y + 3, "Descripción", { size: 9, bold: true, color: [255, 255, 255] });
    doc.text(colQty, y + 3, "Cant.", { size: 9, bold: true, color: [255, 255, 255], align: "right" });
    doc.text(colUnit, y + 3, "Precio", { size: 9, bold: true, color: [255, 255, 255], align: "right" });
    doc.text(RIGHT - 8, y + 3, "Importe", { size: 9, bold: true, color: [255, 255, 255], align: "right" });
    y += 24;
  };
  header();
  for (const [idx, it] of inv.items.entries()) {
    const pic = assets.items?.[idx] ?? null;
    const textLeft = MARGIN + 8 + (pic ? 46 : 0);
    const lines = wrapText(it.description || "—", colQty - textLeft - 62, 10);
    // Con foto el renglón mide lo que la foto (40 pt) para que no se encime con el siguiente.
    const h = Math.max(Math.max(1, lines.length) * 13 + 8, pic ? 52 : 0);
    if (y + h > BOTTOM) {
      doc.addPage();
      y = MARGIN + 6;
      header();
    }
    if (pic) {
      const f = fit(pic, 40, 40);
      doc.image(doc.addImage(pic), MARGIN + 8, y - 9, f.w, f.h);
    }
    lines.forEach((l, i) => doc.text(textLeft, y + i * 13, l, { size: 10 }));
    doc.text(colQty, y, String(it.quantity), { size: 10, align: "right" });
    doc.text(colUnit, y, money(it.unitCents), { size: 10, align: "right" });
    doc.text(RIGHT - 8, y, money(lineTotalCents(it)), { size: 10, align: "right" });
    y += h;
    doc.line(MARGIN, y - 14, RIGHT, y - 14, LIGHT, 0.5);
  }
  y += 6;

  // ── Totales
  const rows: [string, string, boolean][] = [];
  if (totals.discountCents > 0 || inv.taxRateBp > 0) rows.push(["Subtotal", money(totals.subtotalCents), false]);
  if (totals.discountCents > 0) rows.push(["Descuento", `-${money(totals.discountCents)}`, false]);
  if (inv.taxRateBp > 0) rows.push([`IVA (${inv.taxRateBp / 100}%)`, money(totals.taxCents), false]);
  rows.push([inv.docType === "recibo" && inv.status === "pagada" ? "TOTAL PAGADO" : "TOTAL", money(totals.totalCents), true]);
  ensure(rows.length * 18 + 10);
  for (const [label, value, strong] of rows) {
    if (strong) {
      doc.line(RIGHT - 210, y - 12, RIGHT, y - 12, accent, 1);
      doc.text(RIGHT - 210, y + 4, label, { size: 12, bold: true });
      doc.text(RIGHT, y + 4, value, { size: 12, bold: true, color: accent, align: "right" });
      y += 24;
    } else {
      doc.text(RIGHT - 210, y, label, { size: 10, color: GRAY });
      doc.text(RIGHT, y, value, { size: 10, align: "right" });
      y += 16;
    }
  }
  y += 8;

  // ── Pago, notas y pie
  const block = (title: string, body: string) => {
    const lines = wrapText(body, RIGHT - MARGIN, 9.5);
    ensure(16 + lines.length * 12 + 8);
    doc.text(MARGIN, y, title.toUpperCase(), { size: 8, bold: true, color: GRAY });
    y += 13;
    for (const l of lines) {
      doc.text(MARGIN, y, l, { size: 9.5 });
      y += 12;
    }
    y += 8;
  };
  if (inv.paymentMethod) block("Forma de pago", inv.paymentMethod);
  if (inv.status === "pendiente" && iss.paymentInstructions.trim()) block("Para pagar", iss.paymentInstructions.trim());
  if (inv.notes.trim()) block("Notas", inv.notes.trim());

  // ── Fotos del documento: una fila, cada una ajustada a su celda
  const gallery = assets.images ?? [];
  if (gallery.length > 0) {
    const gap = 10;
    const cellW = (RIGHT - MARGIN - gap * (gallery.length - 1)) / gallery.length;
    const sized = gallery.map((p) => fit(p, cellW, 150));
    const rowH = Math.max(...sized.map((s) => s.h));
    ensure(16 + rowH + 8);
    doc.text(MARGIN, y, "IMÁGENES", { size: 8, bold: true, color: GRAY });
    y += 10;
    let x = MARGIN;
    gallery.forEach((p, i) => {
      doc.image(doc.addImage(p), x, y, sized[i]!.w, sized[i]!.h);
      x += cellW + gap;
    });
    y += rowH + 14;
  }
  if (iss.footerNote.trim()) {
    ensure(40);
    y += 6;
    doc.line(MARGIN, y, RIGHT, y, LIGHT, 0.8);
    y += 16;
    for (const l of wrapText(iss.footerNote.trim(), RIGHT - MARGIN, 9)) {
      doc.text(PDF_PAGE_WIDTH / 2, y, l, { size: 9, color: GRAY, align: "center" });
      y += 12;
    }
  }
  return doc.toBuffer();
}

/** Nombre de archivo sin espacios ni símbolos: «Cotizacion-COT-0007.pdf». */
export function invoicePdfFileName(inv: Pick<InvoiceDto, "docType" | "number">): string {
  return `${invoiceFileBase(inv)}.pdf`;
}
