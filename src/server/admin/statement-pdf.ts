/**
 * Generador mínimo de PDF para el estado de cuenta de un cliente.
 *
 * Escrito a mano (sin dependencias) a propósito: el build de Docker instala con
 * lockfile congelado y el núcleo evita terceros (Constitución II). Solo usa las
 * fuentes estándar Helvetica / Helvetica-Bold (no hay que incrustar nada) y el
 * juego de caracteres WinAnsi, que cubre el español (acentos, ñ, ¿, ¡).
 *
 * `buildStatementPdf` es pura: recibe datos ya resueltos y devuelve los bytes.
 */

import type { PdfImage } from "@/server/admin/pdf-image";

type StatementPayment = {
  folio: string;
  paidAt: Date;
  concept: string;
  periodFrom: Date | null;
  periodTo: Date | null;
  method: string | null;
  amountCents: number;
  currency: string;
};

export type StatementData = {
  issuerName: string;
  issuerTradeName?: string | null;
  issuerEmail?: string | null;
  issuerPhone?: string | null;
  issuedAt: Date;
  statementNumber: string;
  client: {
    name: string;
    ownerName: string | null;
    ownerEmail: string | null;
    createdAt: Date;
  };
  plan: {
    name: string | null;
    amountCents: number | null;
    currency: string;
    cycle: string | null;
  };
  /** Situación del servicio en palabras: "Al corriente", "Pago vencido", "Suspendido"… */
  statusLabel: string;
  statusTone: "ok" | "warn" | "bad";
  nextPaymentDueAt: Date | null;
  payments: StatementPayment[];
  /** Logo ya preparado; sin él se dibuja la inicial del negocio sobre el acento. */
  logo?: PdfImage | null;
  /** Color de marca (RGB 0–1); por defecto, el azul de la plantilla. */
  accent?: [number, number, number];
};

const TIMEZONE = "America/Tijuana";

export const W = 595.28;
export const H = 841.89;
export const MARGIN = 48;

/** Anchos de Helvetica (por 1000 em) para ASCII 32–126; el resto se aproxima. */
const HELV = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556,
  556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278,
  500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469,
  556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500,
  278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

export function textWidth(text: string, size: number, bold = false): number {
  let w = 0;
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    w += code >= 32 && code <= 126 ? HELV[code - 32]! : 556;
  }
  return ((w * (bold ? 1.06 : 1)) / 1000) * size;
}

/** Caracteres fuera de Latin-1 que WinAnsi sí tiene en 0x80–0x9F. */
const WIN_ANSI_EXTRA: Record<string, number> = {
  "—": 0x97,
  "–": 0x96,
  "•": 0x95,
  "…": 0x85,
  "‘": 0x91,
  "’": 0x92,
  "“": 0x93,
  "”": 0x94,
};

function encodePdfString(text: string): string {
  let out = "(";
  for (const ch of text) {
    let code = ch.charCodeAt(0);
    if (code > 255) code = WIN_ANSI_EXTRA[ch] ?? 0x3f;
    if (code === 0x28 || code === 0x29 || code === 0x5c) out += "\\" + String.fromCharCode(code);
    else if (code < 32) out += " ";
    else out += String.fromCharCode(code);
  }
  return out + ")";
}

export const COLORS = {
  ink: [0.1, 0.12, 0.18],
  muted: [0.42, 0.46, 0.55],
  line: [0.85, 0.87, 0.91],
  brand: [0.13, 0.25, 0.4],
  dark: [0.02, 0.02, 0.05],
  head: [0.95, 0.96, 0.98],
  ok: [0.09, 0.5, 0.29],
  warn: [0.72, 0.45, 0.04],
  bad: [0.75, 0.15, 0.15],
} as const;

export type Rgb = readonly [number, number, number];

export class Page {
  ops: string[] = [];
  text(x: number, y: number, s: string, size = 10, opts: { bold?: boolean; color?: Rgb; right?: boolean } = {}) {
    const bold = opts.bold ?? false;
    const c = opts.color ?? COLORS.ink;
    const px = opts.right ? x - textWidth(s, size, bold) : x;
    this.ops.push(
      `BT ${c[0]} ${c[1]} ${c[2]} rg /${bold ? "F2" : "F1"} ${size} Tf ${px.toFixed(2)} ${y.toFixed(2)} Td ${encodePdfString(s)} Tj ET`
    );
  }
  rect(x: number, y: number, w: number, h: number, color: Rgb) {
    this.ops.push(`${color[0]} ${color[1]} ${color[2]} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  }
  image(x: number, y: number, w: number, h: number) {
    this.ops.push(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm /Im1 Do Q`);
  }
  hline(x1: number, x2: number, y: number, color: Rgb = COLORS.line) {
    this.ops.push(`${color[0]} ${color[1]} ${color[2]} RG 0.6 w ${x1.toFixed(2)} ${y.toFixed(2)} m ${x2.toFixed(2)} ${y.toFixed(2)} l S`);
  }
  /** Línea recta de cualquier ángulo y grosor. */
  line(x1: number, y1: number, x2: number, y2: number, color: Rgb = COLORS.line, width = 0.6) {
    this.ops.push(
      `${color[0]} ${color[1]} ${color[2]} RG ${width} w 1 J ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`
    );
  }
  /** Rectángulo con esquinas redondeadas (radio `r`), relleno y/o borde. */
  roundRect(x: number, y: number, w: number, h: number, r: number, opts: { fill?: Rgb; stroke?: Rgb; width?: number } = {}) {
    const k = Math.min(r, w / 2, h / 2);
    const c = k * 0.5523;
    const f = (n: number) => n.toFixed(2);
    const path =
      `${f(x + k)} ${f(y)} m ${f(x + w - k)} ${f(y)} l ${f(x + w - k + c)} ${f(y)} ${f(x + w)} ${f(y + k - c)} ${f(x + w)} ${f(y + k)} c ` +
      `${f(x + w)} ${f(y + h - k)} l ${f(x + w)} ${f(y + h - k + c)} ${f(x + w - k + c)} ${f(y + h)} ${f(x + w - k)} ${f(y + h)} c ` +
      `${f(x + k)} ${f(y + h)} l ${f(x + k - c)} ${f(y + h)} ${f(x)} ${f(y + h - k + c)} ${f(x)} ${f(y + h - k)} c ` +
      `${f(x)} ${f(y + k)} l ${f(x)} ${f(y + k - c)} ${f(x + k - c)} ${f(y)} ${f(x + k)} ${f(y)} c h`;
    const parts: string[] = [];
    if (opts.fill) parts.push(`${opts.fill[0]} ${opts.fill[1]} ${opts.fill[2]} rg`);
    if (opts.stroke) parts.push(`${opts.stroke[0]} ${opts.stroke[1]} ${opts.stroke[2]} RG ${opts.width ?? 0.8} w`);
    const paint = opts.fill && opts.stroke ? "B" : opts.fill ? "f" : "S";
    this.ops.push(`${parts.join(" ")} ${path} ${paint}`);
  }
}

export function money(cents: number, currency: string): string {
  const n = (cents / 100).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `$${n} ${currency}`;
}

export function date(d: Date | null): string {
  if (!d) return "—";
  return d.toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: TIMEZONE });
}

const CYCLE_LABEL: Record<string, string> = { mensual: "Mensual", anual: "Anual" };

export function buildStatementPdf(data: StatementData): Buffer {
  const pages: Page[] = [];
  let page = new Page();
  pages.push(page);
  let y = H - MARGIN;

  function newPage() {
    page = new Page();
    pages.push(page);
    y = H - MARGIN;
    page.text(MARGIN, y, `${data.issuerName} — Estado de cuenta (continuación)`, 9, { color: COLORS.muted });
    y -= 26;
  }

  // ---- Encabezado: banda oscura con el logo completo, folio a la derecha y datos del emisor
  const accent: Rgb = data.accent ?? COLORS.brand;
  const bandH = 78;
  page.rect(0, H - bandH, W, bandH, COLORS.dark);
  const logoH = 50;
  if (data.logo) {
    const w = logoH * (data.logo.width / data.logo.height);
    page.image(MARGIN, H - bandH + (bandH - logoH) / 2, w, logoH);
  } else {
    page.text(MARGIN, H - 47, data.issuerName, 20, { bold: true, color: [1, 1, 1] });
  }
  page.text(W - MARGIN, H - 32, `No. ${data.statementNumber}`, 10, { bold: true, color: [1, 1, 1], right: true });
  page.text(W - MARGIN, H - 48, `Emitido el ${date(data.issuedAt)}`, 10, { color: [0.75, 0.78, 0.85], right: true });
  page.rect(0, H - bandH - 2.5, W, 2.5, accent);
  y = H - bandH - 28;
  page.text(MARGIN, y, "Estado de cuenta y comprobante de pago", 13, { bold: true, color: COLORS.ink });
  const issuerBits = [
    data.issuerTradeName ? `Marca comercial: ${data.issuerTradeName}` : null,
    data.issuerEmail,
    data.issuerPhone,
  ].filter(Boolean) as string[];
  y -= 15;
  page.text(MARGIN, y, `${data.issuerName}${issuerBits.length ? " · " + issuerBits.join(" · ") : ""}`, 9, {
    color: COLORS.muted,
  });
  y -= 30;

  // ---- Cliente / Servicio (dos columnas)
  const colR = W / 2 + 10;
  page.text(MARGIN, y, "CLIENTE", 8, { bold: true, color: COLORS.muted });
  page.text(colR, y, "SERVICIO", 8, { bold: true, color: COLORS.muted });
  y -= 16;
  page.text(MARGIN, y, fit(data.client.name, 13, colR - MARGIN - 16, true), 13, { bold: true });
  page.text(colR, y, fit(data.plan.name ?? "Plan personalizado", 13, W - MARGIN - colR, true), 13, { bold: true });
  y -= 15;
  page.text(MARGIN, y, data.client.ownerName ?? "Sin dueño registrado", 10, { color: COLORS.muted });
  page.text(
    colR,
    y,
    data.plan.amountCents !== null
      ? `${money(data.plan.amountCents, data.plan.currency)}${data.plan.cycle ? ` · ${CYCLE_LABEL[data.plan.cycle] ?? data.plan.cycle}` : ""}`
      : "Monto sin definir",
    10,
    { color: COLORS.muted }
  );
  y -= 13;
  page.text(MARGIN, y, data.client.ownerEmail ?? "—", 10, { color: COLORS.muted });
  page.text(colR, y, `Próximo pago: ${date(data.nextPaymentDueAt)}`, 10, { color: COLORS.muted });
  y -= 13;
  page.text(MARGIN, y, `Cliente desde ${date(data.client.createdAt)}`, 10, { color: COLORS.muted });
  const tone = COLORS[data.statusTone];
  page.text(colR, y, `Estado: ${data.statusLabel}`, 10, { bold: true, color: tone });
  y -= 30;

  // ---- Tabla de pagos
  page.text(MARGIN, y, "PAGOS REGISTRADOS", 8, { bold: true, color: COLORS.muted });
  y -= 10;
  const cols = {
    folio: MARGIN + 6,
    fecha: MARGIN + 74,
    concepto: MARGIN + 138,
    periodo: MARGIN + 246,
    metodo: MARGIN + 362,
    monto: W - MARGIN - 6,
  };
  function tableHeader() {
    page.rect(MARGIN, y - 18, W - 2 * MARGIN, 20, COLORS.head);
    const hy = y - 12;
    page.text(cols.folio, hy, "FOLIO", 8, { bold: true, color: COLORS.muted });
    page.text(cols.fecha, hy, "FECHA", 8, { bold: true, color: COLORS.muted });
    page.text(cols.concepto, hy, "CONCEPTO", 8, { bold: true, color: COLORS.muted });
    page.text(cols.periodo, hy, "PERIODO CUBIERTO", 8, { bold: true, color: COLORS.muted });
    page.text(cols.metodo, hy, "FORMA", 8, { bold: true, color: COLORS.muted });
    page.text(cols.monto, hy, "MONTO", 8, { bold: true, color: COLORS.muted, right: true });
    y -= 20;
  }
  tableHeader();

  const ordered = [...data.payments].sort((a, b) => b.paidAt.getTime() - a.paidAt.getTime());
  const hasCharge = data.plan.amountCents !== null && data.plan.amountCents > 0;
  if (ordered.length === 0) {
    y -= 20;
    page.text(MARGIN + 6, y, "Aún no hay pagos registrados para este cliente.", 10, { color: COLORS.muted });
    page.hline(MARGIN, W - MARGIN, y - 7);
    if (hasCharge) {
      // Sin pagos y con un monto a cobrar: se muestra el plan y el próximo cobro como pendiente.
      y -= 20;
      const conceptW = cols.periodo - cols.concepto - 8;
      page.text(cols.folio, y, "PENDIENTE", 9, { bold: true, color: COLORS.warn });
      page.text(cols.fecha, y, date(data.nextPaymentDueAt), 9);
      page.text(cols.concepto, y, fit(data.plan.name ?? "Plan personalizado", 9, conceptW), 9);
      page.text(
        cols.periodo,
        y,
        data.plan.cycle ? `Ciclo ${(CYCLE_LABEL[data.plan.cycle] ?? data.plan.cycle).toLowerCase()}` : "—",
        8.5,
        { color: COLORS.muted }
      );
      page.text(cols.metodo, y, "Próximo cobro", 9, { color: COLORS.muted });
      page.text(cols.monto, y, money(data.plan.amountCents!, data.plan.currency), 9, { right: true });
      page.hline(MARGIN, W - MARGIN, y - 7);
    }
  }
  for (const p of ordered) {
    if (y < 150) {
      newPage();
      tableHeader();
    }
    y -= 20;
    const period =
      p.periodFrom || p.periodTo ? `${date(p.periodFrom)} - ${date(p.periodTo)}` : "—";
    const conceptW = cols.periodo - cols.concepto - 8;
    const periodW = cols.metodo - cols.periodo - 6;
    const methodW = W - MARGIN - 6 - 74 - cols.metodo;
    page.text(cols.folio, y, p.folio, 9, { bold: true });
    page.text(cols.fecha, y, date(p.paidAt), 9);
    page.text(cols.concepto, y, fit(p.concept, 9, conceptW), 9);
    page.text(cols.periodo, y, fit(period, 8.5, periodW), 8.5, { color: COLORS.muted });
    page.text(cols.metodo, y, fit(p.method ?? "—", 9, methodW), 9, { color: COLORS.muted });
    page.text(cols.monto, y, money(p.amountCents, p.currency), 9, { right: true });
    page.hline(MARGIN, W - MARGIN, y - 7);
  }

  // ---- Totales
  if (y < 170) newPage();
  y -= 34;
  const totalsByCurrency = new Map<string, number>();
  for (const p of ordered) totalsByCurrency.set(p.currency, (totalsByCurrency.get(p.currency) ?? 0) + p.amountCents);
  if (totalsByCurrency.size === 0) totalsByCurrency.set(data.plan.currency, 0);
  for (const [cur, cents] of totalsByCurrency) {
    page.text(W - MARGIN - 130, y, "Total pagado", 10, { color: COLORS.muted, right: true });
    page.text(W - MARGIN - 6, y, money(cents, cur), 13, { bold: true, right: true });
    y -= 20;
  }
  page.text(
    W - MARGIN - 6,
    y,
    ordered.length ? `Último pago: ${date(ordered[0]!.paidAt)}` : "",
    9,
    { color: COLORS.muted, right: true }
  );

  // ---- Pie legal en todas las páginas
  pages.forEach((pg, i) => {
    pg.hline(MARGIN, W - MARGIN, 64);
    pg.text(
      MARGIN,
      50,
      "Este documento es un estado de cuenta y comprobante de pago, no un comprobante fiscal (CFDI). Si requieres factura, solicítala con tu asesor.",
      7.5,
      { color: COLORS.muted }
    );
    pg.text(MARGIN, 39, `${data.issuerName} · No. ${data.statementNumber}`, 7.5, { color: COLORS.muted });
    pg.text(W - MARGIN, 39, `Página ${i + 1} de ${pages.length}`, 7.5, { color: COLORS.muted, right: true });
  });

  return assemble(pages, data.logo ?? null);
}

/** Recorta con "…" hasta que el texto quepa en `maxWidth` puntos. */
export function fit(s: string, size: number, maxWidth: number, bold = false): string {
  if (textWidth(s, size, bold) <= maxWidth) return s;
  let out = s;
  while (out.length > 1 && textWidth(`${out}…`, size, bold) > maxWidth) out = out.slice(0, -1);
  return `${out.trimEnd()}…`;
}

/** Arma el archivo: catálogo, páginas, fuentes, tabla xref y trailer. */
export function assemble(pages: Page[], logo: PdfImage | null): Buffer {
  const chunks: Buffer[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (s: string) => {
    const b = Buffer.from(s, "latin1");
    chunks.push(b);
    length += b.length;
  };
  const obj = (n: number, body: string) => {
    offsets[n] = length;
    push(`${n} 0 obj\n${body}\nendobj\n`);
  };

  push("%PDF-1.4\n%âãÏÓ\n");
  // 1 Catalog, 2 Pages, 3 F1, 4 F2, [imagen, [smask]], luego (Page, Content) por página
  let next = 5;
  const imgObj = logo ? next++ : null;
  const smaskObj = logo?.alpha ? next++ : null;
  const firstPage = next;
  const kids = pages.map((_, i) => `${firstPage + i * 2} 0 R`).join(" ");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  obj(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  obj(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  if (logo && imgObj) {
    obj(
      imgObj,
      `<< /Type /XObject /Subtype /Image /Width ${logo.width} /Height ${logo.height} /ColorSpace /${logo.colorSpace} /BitsPerComponent 8 /Filter /${logo.filter}${smaskObj ? ` /SMask ${smaskObj} 0 R` : ""} /Length ${logo.data.length} >>\nstream\n${logo.data.toString("latin1")}\nendstream`
    );
    if (logo.alpha && smaskObj) {
      obj(
        smaskObj,
        `<< /Type /XObject /Subtype /Image /Width ${logo.width} /Height ${logo.height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${logo.alpha.length} >>\nstream\n${logo.alpha.toString("latin1")}\nendstream`
      );
    }
  }
  const xobjects = imgObj ? ` /XObject << /Im1 ${imgObj} 0 R >>` : "";
  pages.forEach((pg, i) => {
    const pageNo = firstPage + i * 2;
    const content = pg.ops.join("\n");
    obj(
      pageNo,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xobjects} >> /Contents ${pageNo + 1} 0 R >>`
    );
    obj(pageNo + 1, `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`);
  });

  const total = firstPage + pages.length * 2;
  const xrefAt = length;
  let xref = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let n = 1; n < total; n++) xref += `${String(offsets[n]).padStart(10, "0")} 00000 n \n`;
  push(xref);
  push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`);
  return Buffer.concat(chunks);
}
