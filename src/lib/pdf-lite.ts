/**
 * Generador de PDF mínimo, sin dependencias: texto (Helvetica y Helvetica-Bold, codificación WinAnsi = lo que necesita el
 * español), rectángulos, líneas e imágenes JPEG (el PDF las guarda tal cual, sin recomprimir). Suficiente para una cotización, un recibo o una factura; no pretende ser una librería
 * general. Todo en puntos PDF (A4 = 595×842) con el origen ARRIBA a la izquierda, porque así se piensa un documento.
 */

export const PDF_PAGE_WIDTH = 595.28;
export const PDF_PAGE_HEIGHT = 841.89;

export type Rgb = [number, number, number];

/** Anchos de Helvetica (por 1000) de ' ' (32) a '~' (126). */
const HELV = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556,
  556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
/** Anchos de Helvetica-Bold, mismo rango. */
const HELV_BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611,
  611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];

/** Caracteres fuera de Latin-1 que WinAnsi sí tiene (código de byte). */
const WIN_ANSI_EXTRA: Record<string, number> = {
  "€": 0x80,
  "‚": 0x82,
  "„": 0x84,
  "…": 0x85,
  "‘": 0x91,
  "’": 0x92,
  "“": 0x93,
  "”": 0x94,
  "•": 0x95,
  "–": 0x96,
  "—": 0x97,
  "™": 0x99,
};

/** Cada carácter a su byte WinAnsi; lo que no existe (emojis, CJK…) se vuelve «?». */
function toWinAnsi(s: string): string {
  let out = "";
  for (const ch of s.normalize("NFC")) {
    const code = ch.codePointAt(0)!;
    if (code === 0x0a || code === 0x0d || code === 0x09) out += " ";
    else if (code >= 32 && code <= 126) out += ch;
    else if (code >= 0xa0 && code <= 0xff) out += ch;
    else if (WIN_ANSI_EXTRA[ch] !== undefined) out += String.fromCharCode(WIN_ANSI_EXTRA[ch]!);
    else if (code === 0x200d || (code >= 0xfe00 && code <= 0xfe0f)) continue; // unión/variación de emojis
    else out += "?";
  }
  return out;
}

/** Ancho aproximado (puntos) de un texto: Helvetica real para ASCII; el resto, como la letra base. */
export function textWidth(s: string, size: number, bold = false): number {
  const table = bold ? HELV_BOLD : HELV;
  let w = 0;
  for (const ch of toWinAnsi(s)) {
    const code = ch.charCodeAt(0);
    if (code >= 32 && code <= 126) w += table[code - 32]!;
    else {
      const base = ch.normalize("NFD").charCodeAt(0);
      w += base >= 32 && base <= 126 ? table[base - 32]! : 556;
    }
  }
  return (w * size) / 1000;
}

/** Parte un texto en renglones que caben en `maxWidth`. Respeta saltos de línea y corta palabras demasiado largas. */
export function wrapText(s: string, maxWidth: number, size: number, bold = false): string[] {
  const lines: string[] = [];
  for (const para of s.split(/\r?\n/)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      let w = word;
      while (textWidth(w, size, bold) > maxWidth && w.length > 1) {
        // Palabra más ancha que el renglón (una URL): se corta donde quepa.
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
        if (line) lines.push(line);
        line = w;
      }
    }
    lines.push(line);
  }
  return lines;
}

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
const num = (n: number) => (Math.round(n * 100) / 100).toString();
const rgb = (c: Rgb) => c.map((v) => num(v / 255)).join(" ");

/** «#0d5bff» → [13, 91, 255]; si no es un color válido, el que se dé por defecto. */
export function hexToRgb(hex: string, fallback: Rgb = [13, 91, 255]): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return fallback;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Una imagen JPEG lista para incrustar: los bytes del archivo y su tamaño en píxeles. */
export type PdfJpeg = { jpeg: Buffer; width: number; height: number };

export class PdfDoc {
  private pages: string[][] = [[]];
  private pictures: PdfJpeg[] = [];

  /** Registra una imagen y devuelve su número; se dibuja (en cualquier página) con `image`. */
  addImage(pic: PdfJpeg): number {
    this.pictures.push(pic);
    return this.pictures.length - 1;
  }

  /** Dibuja la imagen `index` con su esquina superior izquierda en (x, y), ajustada a w × h puntos. */
  image(index: number, x: number, y: number, w: number, h: number) {
    if (!this.pictures[index]) return;
    this.ops().push(`q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(PDF_PAGE_HEIGHT - y - h)} cm /Im${index} Do Q`);
  }

  get pageCount() {
    return this.pages.length;
  }

  addPage() {
    this.pages.push([]);
  }

  private ops(): string[] {
    return this.pages[this.pages.length - 1]!;
  }

  /** Texto con su línea base en `y` (desde arriba). `align: "right"` ancla `x` al borde derecho del texto. */
  text(
    x: number,
    y: number,
    s: string,
    opts: { size?: number; bold?: boolean; color?: Rgb; align?: "left" | "right" | "center" } = {}
  ) {
    const size = opts.size ?? 10;
    const bold = opts.bold ?? false;
    const w = textWidth(s, size, bold);
    const px = opts.align === "right" ? x - w : opts.align === "center" ? x - w / 2 : x;
    this.ops().push(
      `BT /${bold ? "F2" : "F1"} ${num(size)} Tf ${rgb(opts.color ?? [0, 0, 0])} rg ${num(px)} ${num(
        PDF_PAGE_HEIGHT - y
      )} Td (${esc(toWinAnsi(s))}) Tj ET`
    );
  }

  rect(x: number, y: number, w: number, h: number, fill: Rgb) {
    this.ops().push(`${rgb(fill)} rg ${num(x)} ${num(PDF_PAGE_HEIGHT - y - h)} ${num(w)} ${num(h)} re f`);
  }

  line(x1: number, y1: number, x2: number, y2: number, color: Rgb = [200, 200, 200], width = 0.6) {
    this.ops().push(
      `${rgb(color)} RG ${num(width)} w ${num(x1)} ${num(PDF_PAGE_HEIGHT - y1)} m ${num(x2)} ${num(PDF_PAGE_HEIGHT - y2)} l S`
    );
  }

  toBuffer(): Buffer {
    const objs: string[] = [];
    const add = (body: string) => objs.push(body) && objs.length;
    add("<< /Type /Catalog /Pages 2 0 R >>"); // 1
    // 2 = Pages (se completa con los hijos); 3 y 4 = fuentes
    objs.push("");
    add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"); // 3
    add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"); // 4
    // 5… = imágenes (cada una un XObject con su JPEG tal cual: DCTDecode)
    const imageIds = this.pictures.map((p) =>
      add(
        `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB ` +
          `/BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n${p.jpeg.toString("latin1")}\nendstream`
      )
    );
    const xobjects = imageIds.length
      ? ` /XObject << ${imageIds.map((id, i) => `/Im${i} ${id} 0 R`).join(" ")} >>`
      : "";
    const kids: number[] = [];
    for (const ops of this.pages) {
      const content = ops.join("\n");
      const contentId = add(`<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`);
      const pageId = add(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(PDF_PAGE_WIDTH)} ${num(PDF_PAGE_HEIGHT)}] ` +
          `/Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xobjects} >> /Contents ${contentId} 0 R >>`
      );
      kids.push(pageId);
    }
    objs[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;

    let out = "%PDF-1.4\n";
    const offsets: number[] = [];
    objs.forEach((body, i) => {
      offsets.push(Buffer.byteLength(out, "latin1"));
      out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xref = Buffer.byteLength(out, "latin1");
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
    for (const o of offsets) out += `${String(o).padStart(10, "0")} 00000 n \n`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(out, "latin1");
  }
}
