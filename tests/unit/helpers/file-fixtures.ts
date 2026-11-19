import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import sharp from "sharp";
import { PdfDoc } from "@/lib/pdf-lite";
import { crc32, writeZip } from "@/lib/zip-lite";

/** Fixtures generados en código para las pruebas de lectura de archivos (nada de binarios en el repo). */

export function pdfWithText(lines: string[], pages = 1): Buffer {
  const doc = new PdfDoc();
  for (let p = 0; p < pages; p++) {
    if (p > 0) doc.addPage();
    lines.forEach((l, i) => doc.text(50, 80 + i * 22, l, { size: 14 }));
  }
  return doc.toBuffer();
}

/** PNG con texto negro sobre blanco, dibujado con @napi-rs/canvas (lo que lee el OCR). */
export function textPng(lines: string[], opts: { width?: number; height?: number; size?: number } = {}): Buffer {
  const width = opts.width ?? 900;
  const size = opts.size ?? 34;
  const height = opts.height ?? Math.max(240, 90 + lines.length * (size + 18));
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#000000";
  ctx.font = `${size}px sans-serif`;
  lines.forEach((l, i) => ctx.fillText(l, 40, 70 + i * (size + 18)));
  return canvas.toBuffer("image/png");
}

export async function textJpeg(lines: string[]): Promise<Buffer> {
  return sharp(textPng(lines)).jpeg({ quality: 92 }).toBuffer();
}

/** PDF «escaneado»: la página es una foto con el texto dibujado, sin texto real. */
export async function scannedPdf(lines: string[]): Promise<Buffer> {
  const jpeg = await textJpeg(lines);
  const meta = await sharp(jpeg).metadata();
  const doc = new PdfDoc();
  const idx = doc.addImage({ jpeg, width: meta.width ?? 900, height: meta.height ?? 400 });
  doc.image(idx, 30, 40, 535, Math.round(535 * ((meta.height ?? 400) / (meta.width ?? 900))));
  return doc.toBuffer();
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** XLSX mínimo válido: una o más hojas de strings/números; `dateCols` marca columnas con estilo de fecha. */
export function xlsxBuffer(
  sheets: { name: string; rows: (string | number)[][]; dateCols?: number[]; hidden?: boolean }[]
): Buffer {
  const shared: string[] = [];
  const sIdx = (s: string) => {
    const i = shared.indexOf(s);
    if (i >= 0) return i;
    shared.push(s);
    return shared.length - 1;
  };
  const colName = (i: number) => String.fromCharCode(65 + i);
  const sheetXml = sheets.map((sh) => {
    const rows = sh.rows
      .map((r, ri) => {
        const cells = r
          .map((c, ci) => {
            const ref = `${colName(ci)}${ri + 1}`;
            if (typeof c === "number") return `<c r="${ref}"${sh.dateCols?.includes(ci) && ri > 0 ? ' s="1"' : ""}><v>${c}</v></c>`;
            return `<c r="${ref}" t="s"><v>${sIdx(c)}</v></c>`;
          })
          .join("");
        return `<row r="${ri + 1}">${cells}</row>`;
      })
      .join("");
    return `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`;
  });
  const workbook = `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets
    .map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ""} r:id="rId${i + 1}"/>`)
    .join("")}</sheets></workbook>`;
  const rels = `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
    .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
    .join("")}</Relationships>`;
  const styles = `<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>`;
  const sst = `<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${shared.map((s) => `<si><t>${esc(s)}</t></si>`).join("")}</sst>`;
  return writeZip([
    { name: "[Content_Types].xml", data: `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>` },
    { name: "xl/workbook.xml", data: workbook },
    { name: "xl/_rels/workbook.xml.rels", data: rels },
    { name: "xl/styles.xml", data: styles },
    { name: "xl/sharedStrings.xml", data: sst },
    ...sheetXml.map((x, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: x })),
  ]);
}

/** DOCX mínimo: párrafos y (opcional) una tabla. */
export function docxBuffer(paragraphs: string[], table?: string[][]): Buffer {
  const p = (t: string) => `<w:p><w:r><w:t xml:space="preserve">${esc(t)}</w:t></w:r></w:p>`;
  const tbl = table
    ? `<w:tbl><w:tblPr/>${table
        .map((r) => `<w:tr>${r.map((c) => `<w:tc><w:tcPr/>${p(c)}</w:tc>`).join("")}</w:tr>`)
        .join("")}</w:tbl>`
    : "";
  const doc = `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs.map(p).join("")}${tbl}</w:body></w:document>`;
  return writeZip([
    { name: "[Content_Types].xml", data: `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>` },
    { name: "word/document.xml", data: doc },
  ]);
}

// Sin una fuente explícita, `drawtext` pide Fontconfig, que en Windows no existe (y falla): se busca una en cada sistema.
const FONT = [
  "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  "/usr/share/fonts/truetype/freefont/FreeSans.ttf",
  "C:/Windows/Fonts/arial.ttf",
  "/System/Library/Fonts/Supplemental/Arial.ttf",
].find((f) => existsSync(f));

export function ffmpegAvailable(): boolean {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    execFileSync("ffprobe", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/**
 * Video corto de prueba con ffmpeg (fuente lavfi). Con `texts`, cada uno se dibuja en su tramo; sin ellos, una carta de
 * ajuste (`testsrc`) sin texto. `audio` agrega un tono. Devuelve los bytes del MP4 (o WebM con `container: "webm"`).
 */
export function makeVideo(opts: { seconds?: number; texts?: string[]; audio?: boolean; container?: "mp4" | "webm"; fps?: number } = {}): Buffer {
  const seconds = opts.seconds ?? 6;
  const dir = mkdtempSync(path.join(tmpdir(), "vocero-fixture-"));
  try {
    const out = path.join(dir, `v.${opts.container ?? "mp4"}`);
    const texts = opts.texts ?? [];
    const draw = texts.map((t, i) => {
      const from = (seconds / texts.length) * i;
      const to = (seconds / texts.length) * (i + 1);
      // Entre comillas y con «:» escapado (la «C:» de Windows se leería como separador de opciones del filtro).
      return `drawtext=${FONT ? `fontfile='${FONT.replace(/:/g, "\\:")}':` : ""}text='${t.replace(/[':\\]/g, "")}':fontsize=44:fontcolor=black:x=40:y=150:enable='between(t,${from},${to})'`;
    });
    const rate = opts.fps ?? 10;
    const source = texts.length ? `color=c=white:s=800x400:d=${seconds}:r=${rate}` : `gradients=s=320x240:d=${seconds}:r=${rate}`;
    const args = ["-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", source];
    if (opts.audio) args.push("-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`);
    if (draw.length) args.push("-vf", draw.join(","));
    args.push("-pix_fmt", "yuv420p", "-c:v", opts.container === "webm" ? "libvpx" : "libx264");
    if (opts.audio) args.push("-c:a", opts.container === "webm" ? "libvorbis" : "aac", "-shortest");
    args.push(out);
    execFileSync("ffmpeg", args, { stdio: "ignore" });
    return readFileSync(out);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** PDF con el diccionario /Encrypt (manejador estándar) pero sin contraseña conocida: pdfjs pide contraseña. */
export function encryptedPdf(): Buffer {
  const plain = pdfWithText(["secreto"]).toString("latin1");
  const hex32 = "00".repeat(32);
  return Buffer.from(
    plain.replace(
      "/Root 1 0 R >>",
      `/Root 1 0 R /ID [<00112233445566778899aabbccddeeff> <00112233445566778899aabbccddeeff>] /Encrypt << /Filter /Standard /V 1 /R 2 /O <${hex32}> /U <${hex32}> /P -4 >> >>`
    ),
    "latin1"
  );
}

/** PNG que declara dimensiones gigantes (30000×30000) sin traer los datos: una bomba de descompresión de imagen. */
export function pixelBombPng(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(30000, 0);
  ihdr.writeUInt32BE(30000, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", Buffer.from([0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01])), chunk("IEND", Buffer.alloc(0))]);
}
