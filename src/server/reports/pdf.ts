import { Page, assemble, COLORS, fit, textWidth, H, MARGIN, W, type Rgb } from "@/server/admin/statement-pdf";
import { prepareLogo, type PdfImage } from "@/server/admin/pdf-image";
import { readMediaFile } from "@/server/whatsapp/media";
import { SIDEBAR_LOGO_ASSET } from "@/lib/favicon";
import { getBranding } from "@/server/branding";

/**
 * Documento PDF genérico para Informes y Reportes: encabezado con la marca del
 * negocio, datos del documento, bloques (secciones, campos, casillas, tablas, resumen, diagrama dental)
 * y pie con paginación. Escrito sobre las mismas primitivas sin dependencias que
 * el estado de cuenta (Constitución II): Helvetica estándar + WinAnsi.
 */

export type PdfBlock =
  | { kind: "heading"; text: string }
  | { kind: "field"; label: string; value: string }
  /** Casilla marcada o vacía (campos «sí / no»): se dibuja, no se escribe «Sí» / «No». */
  | { kind: "check"; label: string; checked: boolean }
  | { kind: "summary"; items: { label: string; value: string }[] }
  | { kind: "table"; headers: string[]; rows: string[][]; weights?: number[]; align?: ("left" | "right")[] }
  /** Dibujo de las dos arcadas con el estado de cada pieza (numeración FDI) y su leyenda. */
  | {
      kind: "toothchart";
      upper: number[];
      lower: number[];
      /** Piezas con hallazgo: color de relleno y borde, y la letra que va dentro. */
      marks: Record<number, { bg: Rgb; border: Rgb; code: string }>;
      legend: { label: string; bg: Rgb; border: Rgb; code: string }[];
      /** Resumen en texto («Caries: 46 · Obturado: 15»), debajo del dibujo. */
      summary?: string;
    }
  | { kind: "note"; text: string };

type PdfDoc = {
  orgName: string;
  /** Datos del negocio bajo su nombre: dirección, teléfono… */
  orgLine?: string | null;
  logo?: PdfImage | null;
  accent?: Rgb;
  /** Etiqueta corta arriba a la derecha: "INF-0007" o el nombre del reporte. */
  tag: string;
  /** Línea bajo la etiqueta: fecha de emisión, etc. */
  tagSub?: string;
  title: string;
  subtitle?: string | null;
  /** Insignia junto al título («Final», «Borrador»). */
  status?: { label: string; tone: "ok" | "warn" | "muted" } | null;
  meta?: { label: string; value: string }[];
  blocks: PdfBlock[];
  /** Renglones de firma al final ("Elaboró", "Recibí"). */
  signatures?: { label: string; name?: string }[];
  footer?: string;
};

const BOTTOM = 84;
const SOFT: Rgb = [0.975, 0.98, 0.987];
const ZEBRA: Rgb = [0.982, 0.985, 0.99];

/** Parte un texto en renglones que quepan en `maxWidth`, respetando saltos de línea y palabras largas. */
export function wrapText(text: string, size: number, maxWidth: number, bold = false): string[] {
  const lines: string[] = [];
  for (const para of text.replace(/\r\n/g, "\n").split("\n")) {
    if (para.trim() === "") {
      lines.push("");
      continue;
    }
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      let w = word;
      // Una palabra más ancha que el renglón se corta por caracteres.
      while (textWidth(w, size, bold) > maxWidth) {
        let cut = w.length - 1;
        while (cut > 1 && textWidth(w.slice(0, cut), size, bold) > maxWidth) cut--;
        if (line) {
          lines.push(line);
          line = "";
        }
        lines.push(w.slice(0, cut));
        w = w.slice(cut);
      }
      const candidate = line ? `${line} ${w}` : w;
      if (textWidth(candidate, size, bold) <= maxWidth) line = candidate;
      else {
        lines.push(line);
        line = w;
      }
    }
    lines.push(line);
  }
  return lines.length ? lines : [""];
}

export function hexToRgb01(hex: string | undefined | null): Rgb | undefined {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? "");
  if (!m) return undefined;
  const n = parseInt(m[1]!, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Mezcla un color con blanco (`amount` 0 = el color, 1 = blanco): fondos suaves con el color de la marca. */
function tint(c: Rgb, amount: number): Rgb {
  return [c[0] + (1 - c[0]) * amount, c[1] + (1 - c[1]) * amount, c[2] + (1 - c[2]) * amount];
}

const TONE: Record<"ok" | "warn" | "muted", { fg: Rgb; bg: Rgb }> = {
  ok: { fg: COLORS.ok, bg: [0.87, 0.96, 0.9] },
  warn: { fg: COLORS.warn, bg: [0.99, 0.94, 0.82] },
  muted: { fg: COLORS.muted, bg: [0.92, 0.93, 0.95] },
};

/** Un campo corto cabe en media página: se acomoda en dos columnas. */
function isShortField(b: PdfBlock | undefined): boolean {
  return !!b && b.kind === "field" && b.value.length <= 36 && !b.value.includes("\n") && b.label.length <= 42;
}

export function buildDocumentPdf(doc: PdfDoc): Buffer {
  const pages: Page[] = [];
  let page = new Page();
  pages.push(page);
  const accent: Rgb = doc.accent ?? COLORS.brand;
  const accentSoft = tint(accent, 0.9);
  const contentW = W - 2 * MARGIN;
  let y = H - MARGIN;

  function header(first: boolean) {
    page.rect(0, H - 10, W, 10, accent);
    if (first) {
      const logoH = 44;
      let top = H - 28;
      if (doc.logo) {
        const w = Math.min(logoH * (doc.logo.width / doc.logo.height), 190);
        page.image(MARGIN, top - logoH, w, logoH);
        top -= logoH;
      } else {
        page.text(MARGIN, top - 20, fit(doc.orgName, 20, 300, true), 20, { bold: true });
        top -= 26;
      }
      if (doc.orgLine) {
        page.text(MARGIN, top - 12, fit(doc.orgLine, 8.5, contentW), 8.5, { color: COLORS.muted });
        top -= 14;
      }
      page.text(W - MARGIN, H - 44, doc.tag, 13, { bold: true, right: true, color: accent });
      if (doc.tagSub) page.text(W - MARGIN, H - 58, doc.tagSub, 9, { color: COLORS.muted, right: true });
      y = top - 16;
    } else {
      page.text(MARGIN, H - 30, `${doc.orgName} · ${doc.title} (continuación)`, 8.5, { color: COLORS.muted });
      page.text(W - MARGIN, H - 30, doc.tag, 8.5, { color: COLORS.muted, right: true });
      y = H - 54;
    }
  }

  function newPage() {
    page = new Page();
    pages.push(page);
    header(false);
  }
  function need(h: number) {
    if (y - h < BOTTOM) newPage();
  }

  header(true);

  // Título con barra de color e insignia de estado
  const chipW = doc.status ? textWidth(doc.status.label.toUpperCase(), 8, true) + 22 : 0;
  const titleLines = wrapText(doc.title, 19, contentW - 14 - (chipW ? chipW + 10 : 0), true);
  const titleTop = y;
  for (const l of titleLines) {
    page.text(MARGIN + 12, y - 15, l, 19, { bold: true });
    y -= 23;
  }
  page.rect(MARGIN, y + 2, 4, titleTop - y - 2, accent);
  if (doc.status) {
    const tone = TONE[doc.status.tone];
    page.roundRect(W - MARGIN - chipW, titleTop - 20, chipW, 18, 9, { fill: tone.bg });
    page.text(W - MARGIN - chipW / 2 - textWidth(doc.status.label.toUpperCase(), 8, true) / 2, titleTop - 14, doc.status.label.toUpperCase(), 8, {
      bold: true,
      color: tone.fg,
    });
  }
  if (doc.subtitle) {
    for (const l of wrapText(doc.subtitle, 10.5, contentW - 12)) {
      page.text(MARGIN + 12, y - 4, l, 10.5, { color: COLORS.muted });
      y -= 15;
    }
  }
  y -= 12;

  // Datos del documento en dos columnas, en una tarjeta
  if (doc.meta?.length) {
    const colW = contentW / 2;
    const rows = Math.ceil(doc.meta.length / 2);
    const cardH = rows * 32 + 6;
    page.roundRect(MARGIN, y - cardH + 8, contentW, cardH, 6, { fill: SOFT, stroke: COLORS.line, width: 0.6 });
    page.rect(MARGIN, y - cardH + 14, 3, cardH - 12, accent);
    doc.meta.forEach((m, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = MARGIN + 14 + col * colW;
      const my = y - row * 32 - 6;
      page.text(x, my, m.label.toUpperCase(), 7.5, { bold: true, color: COLORS.muted });
      page.text(x, my - 13, fit(m.value || "—", 10.5, colW - 24, true), 10.5, { bold: true });
    });
    y -= cardH + 12;
  }

  // Un campo de media columna: etiqueta pequeña y valor.
  const drawShort = (b: Extract<PdfBlock, { kind: "field" }>, x: number, w: number, yy: number) => {
    page.text(x, yy, fit(b.label.toUpperCase(), 7.5, w - 6, true), 7.5, { bold: true, color: COLORS.muted });
    page.text(x, yy - 14, fit(b.value || "—", 10.5, w - 10), 10.5);
    page.hline(x, x + w - 12, yy - 20);
  };

  const blocks = doc.blocks;
  for (let bi = 0; bi < blocks.length; bi++) {
    const b = blocks[bi]!;
    switch (b.kind) {
      case "heading": {
        need(44);
        y -= 6;
        page.rect(MARGIN, y - 15, contentW, 20, accentSoft);
        page.rect(MARGIN, y - 15, 3.5, 20, accent);
        page.text(MARGIN + 12, y - 9, b.text.toUpperCase(), 9, { bold: true, color: accent });
        y -= 28;
        break;
      }
      case "field": {
        if (isShortField(b)) {
          // Se juntan los campos cortos seguidos de dos en dos.
          const next = blocks[bi + 1] as Extract<PdfBlock, { kind: "field" }> | undefined;
          const colW = contentW / 2;
          need(34);
          drawShort(b, MARGIN, colW, y);
          if (next && isShortField(next)) {
            drawShort(next, MARGIN + colW + 6, colW - 6, y);
            bi++;
          }
          y -= 32;
          break;
        }
        const lines = wrapText(b.value || "—", 10.5, contentW - 22);
        const boxH = 22 + lines.length * 14 + 8;
        if (boxH <= H - BOTTOM - 120) {
          need(boxH + 6);
          page.roundRect(MARGIN, y - boxH + 12, contentW, boxH, 5, { fill: SOFT, stroke: COLORS.line, width: 0.6 });
          page.rect(MARGIN, y - boxH + 17, 3, boxH - 10, accent);
          page.text(MARGIN + 12, y - 4, b.label.toUpperCase(), 7.5, { bold: true, color: COLORS.muted });
          let ly = y - 20;
          for (const l of lines) {
            page.text(MARGIN + 12, ly, l, 10.5);
            ly -= 14;
          }
          y -= boxH + 6;
        } else {
          // Texto larguísimo: corre por varias páginas sin recuadro.
          need(16 + Math.min(lines.length, 3) * 14);
          page.text(MARGIN, y, b.label.toUpperCase(), 7.5, { bold: true, color: COLORS.muted });
          y -= 15;
          for (const l of lines) {
            if (y < BOTTOM) newPage();
            page.text(MARGIN, y, l, 10.5);
            y -= 14;
          }
          y -= 8;
        }
        break;
      }
      case "check": {
        // Casillas seguidas: de dos en dos.
        const colW = contentW / 2;
        const drawCheck = (c: Extract<PdfBlock, { kind: "check" }>, x: number, yy: number) => {
          const s = 11;
          page.roundRect(x, yy - 2, s, s, 2.5, c.checked ? { fill: accent, stroke: accent, width: 1 } : { fill: [1, 1, 1], stroke: COLORS.muted, width: 0.9 });
          if (c.checked) {
            page.line(x + 2.4, yy + 3.6, x + 4.8, yy + 1.2, [1, 1, 1], 1.5);
            page.line(x + 4.8, yy + 1.2, x + 8.8, yy + 7, [1, 1, 1], 1.5);
          }
          page.text(x + s + 7, yy, fit(c.label, 10, colW - s - 20), 10, { color: c.checked ? COLORS.ink : COLORS.muted });
        };
        const next = blocks[bi + 1];
        need(24);
        drawCheck(b, MARGIN, y);
        if (next && next.kind === "check") {
          drawCheck(next, MARGIN + colW + 6, y);
          bi++;
        }
        y -= 20;
        break;
      }
      case "toothchart": {
        const gap = 12;
        const cell = (contentW - gap) / Math.max(b.upper.length, 1);
        const toothW = Math.min(cell - 6, 24);
        const toothH = 28;
        const legendRows = Math.ceil((b.legend.length + 1) / 4);
        const summaryLines = b.summary ? wrapText(b.summary, 9.5, contentW) : [];
        const total = 14 + toothH * 2 + 56 + legendRows * 16 + summaryLines.length * 13 + 16;
        need(total);
        // Las dos mitades de la arcada (derecha e izquierda del paciente) van separadas por la línea media.
        const xOf = (i: number, n: number) => MARGIN + i * cell + (i >= n / 2 ? gap : 0) + (cell - toothW) / 2;
        const drawTooth = (n: number, i: number, count: number, top: number, numbersAbove: boolean) => {
          const x = xOf(i, count);
          const mark = b.marks[n];
          page.roundRect(x, top - toothH, toothW, toothH, 7, {
            fill: mark?.bg ?? [1, 1, 1],
            stroke: mark?.border ?? [0.62, 0.66, 0.73],
            width: mark ? 1.3 : 0.8,
          });
          if (mark) {
            const w = textWidth(mark.code, 9, true);
            page.text(x + toothW / 2 - w / 2, top - toothH / 2 - 3, mark.code, 9, { bold: true, color: mark.border });
          }
          const nw = textWidth(String(n), 7.5);
          const ny = numbersAbove ? top + 5 : top - toothH - 11;
          page.text(x + toothW / 2 - nw / 2, ny, String(n), 7.5, { color: COLORS.muted, bold: !!mark });
        };
        const upTop = y - 16;
        b.upper.forEach((n, i) => drawTooth(n, i, b.upper.length, upTop, true));
        const lowTop = upTop - toothH - 32;
        b.lower.forEach((n, i) => drawTooth(n, i, b.lower.length, lowTop, false));
        // Línea media y rótulos
        const midX = MARGIN + contentW / 2;
        page.line(midX, upTop + 18, midX, lowTop - toothH - 16, [0.8, 0.83, 0.88], 0.6);
        page.line(MARGIN, upTop - toothH - 16, W - MARGIN, upTop - toothH - 16, [0.8, 0.83, 0.88], 0.6);
        page.text(MARGIN, upTop - toothH - 12, "SUPERIOR", 6.5, { bold: true, color: COLORS.muted });
        page.text(MARGIN, upTop - toothH - 26, "INFERIOR", 6.5, { bold: true, color: COLORS.muted });
        y = lowTop - toothH - 34;
        // Leyenda
        const legend = [{ label: "Sano", bg: [1, 1, 1] as Rgb, border: [0.62, 0.66, 0.73] as Rgb, code: "" }, ...b.legend];
        const lw = contentW / 4;
        legend.forEach((it, i) => {
          const lx = MARGIN + (i % 4) * lw;
          const ly = y - Math.floor(i / 4) * 16;
          page.roundRect(lx, ly - 2, 12, 12, 3, { fill: it.bg, stroke: it.border, width: 1 });
          if (it.code) page.text(lx + 6 - textWidth(it.code, 6.5, true) / 2, ly + 1.2, it.code, 6.5, { bold: true, color: it.border });
          page.text(lx + 18, ly, fit(it.label, 8.5, lw - 24), 8.5, { color: COLORS.ink });
        });
        y -= legendRows * 16 + 6;
        for (const l of summaryLines) {
          page.text(MARGIN, y, l, 9.5, { bold: true });
          y -= 13;
        }
        y -= 4;
        break;
      }
      case "note": {
        for (const l of wrapText(b.text, 8.5, contentW)) {
          need(14);
          page.text(MARGIN, y, l, 8.5, { color: COLORS.muted });
          y -= 12;
        }
        y -= 4;
        break;
      }
      case "summary": {
        need(58);
        const n = b.items.length;
        const gap = 8;
        const cw = (contentW - gap * (n - 1)) / Math.max(n, 1);
        b.items.forEach((it, i) => {
          const x = MARGIN + i * (cw + gap);
          page.roundRect(x, y - 38, cw, 46, 5, { fill: SOFT, stroke: COLORS.line, width: 0.6 });
          page.rect(x + 8, y + 6, 26, 2.5, accent);
          page.text(x + 10, y - 8, fit(it.label.toUpperCase(), 7.5, cw - 20, true), 7.5, { bold: true, color: COLORS.muted });
          page.text(x + 10, y - 28, fit(it.value, 15, cw - 20, true), 15, { bold: true });
        });
        y -= 62;
        break;
      }
      case "table": {
        const cols = b.headers.length;
        const weights = b.weights ?? Array.from({ length: cols }, () => 1);
        const total = weights.reduce((a, c) => a + c, 0);
        const widths = weights.map((w) => (w / total) * contentW);
        const xs = widths.map((_, i) => MARGIN + widths.slice(0, i).reduce((a, c) => a + c, 0));
        const alignRight = (i: number) => b.align?.[i] === "right";
        const drawHeader = () => {
          page.rect(MARGIN, y - 15, contentW, 21, accentSoft);
          page.rect(MARGIN, y - 15, contentW, 1.4, accent);
          b.headers.forEach((h, i) => {
            const x = alignRight(i) ? xs[i]! + widths[i]! - 6 : xs[i]! + 6;
            page.text(x, y - 9, fit(h.toUpperCase(), 7.5, widths[i]! - 12, true), 7.5, { bold: true, color: accent, right: alignRight(i) });
          });
          y -= 24;
        };
        need(60);
        drawHeader();
        if (b.rows.length === 0) {
          page.text(MARGIN + 6, y - 6, "Sin registros en este periodo.", 9.5, { color: COLORS.muted });
          y -= 22;
        }
        b.rows.forEach((row, ri) => {
          if (y - 16 < BOTTOM) {
            newPage();
            drawHeader();
          }
          if (ri % 2 === 1) page.rect(MARGIN, y - 12, contentW, 17, ZEBRA);
          row.forEach((cell, i) => {
            const x = alignRight(i) ? xs[i]! + widths[i]! - 6 : xs[i]! + 6;
            page.text(x, y - 6, fit(cell, 9, widths[i]! - 12), 9, { right: alignRight(i) });
          });
          page.hline(MARGIN, W - MARGIN, y - 12);
          y -= 17;
        });
        y -= 8;
        break;
      }
    }
  }

  // Firmas
  if (doc.signatures?.length) {
    // Compacto: las firmas caben justo arriba del pie; solo pasan a otra hoja si de verdad no hay lugar.
    if (y - 42 < 66) newPage();
    y -= 18;
    const n = doc.signatures.length;
    const gap = 30;
    const sw = (contentW - gap * (n - 1)) / n;
    doc.signatures.forEach((s, i) => {
      const x = MARGIN + i * (sw + gap);
      page.hline(x, x + sw, y, COLORS.ink);
      page.text(x, y - 11, s.label, 9, { bold: true });
      if (s.name) page.text(x, y - 23, fit(s.name, 9, sw), 9, { color: COLORS.muted });
    });
    y -= 34;
  }

  pages.forEach((pg, i) => {
    pg.rect(MARGIN, 63, contentW, 0.8, accent);
    pg.text(MARGIN, 46, fit(`${doc.orgName}${doc.footer ? ` · ${doc.footer}` : ""}`, 8, contentW - 90), 8, { color: COLORS.muted });
    pg.text(W - MARGIN, 46, `Página ${i + 1} de ${pages.length}`, 8, { color: COLORS.muted, right: true });
  });

  return assemble(pages, doc.logo ?? null);
}

/** Nombre, color, logo y datos de contacto del negocio para el encabezado. El logo solo se usa si es PNG o JPEG. */
export async function loadOrgPdfBrand(
  organizationId: string
): Promise<{ orgName: string; accent?: Rgb; logo: PdfImage | null; orgLine?: string | null }> {
  const branding = await getBranding(organizationId);
  let logo: PdfImage | null = null;
  if (branding.sidebarLogo) {
    const bytes = await readMediaFile(organizationId, SIDEBAR_LOGO_ASSET).catch(() => null);
    logo = bytes ? prepareLogo(bytes) : null;
  }
  return { orgName: branding.name, accent: hexToRgb01(branding.accent), logo, orgLine: await orgContactLine(organizationId) };
}

/** «Dirección · Teléfono» de la primera ubicación activa del negocio (si la tiene dada de alta). */
async function orgContactLine(organizationId: string): Promise<string | null> {
  try {
    const { listLocations } = await import("@/server/agenda/resources");
    const locs = await listLocations(organizationId, { onlyActive: true });
    const first = locs.find((l) => l.address?.trim());
    return first?.address?.trim() ? first.address.trim().replace(/\s+/g, " ") : null;
  } catch {
    return null;
  }
}
