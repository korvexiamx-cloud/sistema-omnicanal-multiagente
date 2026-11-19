import path from "node:path";
import {
  buildEmptyInsight,
  buildTableInsight,
  buildTextInsight,
  decodeTextBuffer,
  looksLikeTextBytes,
  normalizeText,
  type Insight,
  type MediaInfo,
} from "@/lib/doc-insight";
import { OfficeError, readDocx, readXlsx, sniffOfficeKind } from "@/lib/office-text";
import { listZip, looksLikeZip, ZipError } from "@/lib/zip-lite";
import { openPdfParser } from "@/server/kb/extract";
import { ocrBest, recognize } from "@/server/documents/ocr";
import { assertBeforeDeadline, DeadlineError, heavyQueue, QueueFullError, withTimeout } from "@/server/documents/queue";
import { readVideo, sniffVideoContainer, type VideoContainer } from "@/server/documents/video";
import { cleanOcrText, looksReadable } from "@/lib/doc-insight";

/**
 * Entendimiento de archivos SIN modelo de IA: PDF, CSV/TXT, Excel, Word, fotos y videos. El texto sale de código
 * propio (pdf-parse, lector ZIP+XML, OCR local con Tesseract, ffmpeg para los fotogramas) y las reglas de
 * `lib/doc-insight.ts` lo clasifican. Nada sale del servidor.
 *
 * Reglas de oro:
 *  - el tipo sale de los BYTES (la extensión y el mime del cliente se pueden falsear);
 *  - topes de tamaño, páginas, filas, duración y tiempo; lo pesado pasa por UNA cola de concurrencia 1;
 *  - NUNCA lanza: siempre devuelve un Insight (si algo falla, con `status: "ilegible"` y el motivo en lenguaje llano).
 */

export const MAX_DOC_BYTES = 25 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 60 * 1024 * 1024;
/** El tope más grande que acepta cualquier entrada (la ruta de prueba lo usa para cortar la subida). */
export const MAX_UNDERSTAND_BYTES = MAX_VIDEO_BYTES;
export const MAX_PDF_PAGES = 30;
export const OCR_PDF_PAGES = 3;
const MAX_TEXT_BYTES = 4 * 1024 * 1024;

/** Cuánto se espera, como máximo, por la lectura de un archivo (incluye la espera en la cola). */
export function readBudgetMs(isVideo: boolean): number {
  return isVideo ? 90_000 : 40_000;
}

export type FileKind =
  | "pdf"
  | "imagen"
  | "video"
  | "xlsx"
  | "docx"
  | "zip"
  | "ole"
  | "texto"
  | "audio"
  | "imagen_no_soportada"
  | "otro";

function isImageBytes(d: Buffer): boolean {
  if (d.length >= 3 && d[0] === 0xff && d[1] === 0xd8 && d[2] === 0xff) return true;
  if (d.length >= 8 && d.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return true;
  if (d.length >= 12 && d.subarray(0, 4).toString("latin1") === "RIFF" && d.subarray(8, 12).toString("latin1") === "WEBP") return true;
  const head = d.subarray(0, 6).toString("latin1");
  if (head === "GIF87a" || head === "GIF89a") return true;
  if (d.length >= 4 && (d.subarray(0, 4).equals(Buffer.from([0x49, 0x49, 0x2a, 0x00])) || d.subarray(0, 4).equals(Buffer.from([0x4d, 0x4d, 0x00, 0x2a])))) return true;
  // BMP: «BM» + tamaño de cabecera DIB válido (evita confundir texto que empieza con «BM»).
  return d.length >= 30 && d[0] === 0x42 && d[1] === 0x4d && [40, 52, 56, 108, 124].includes(d.readUInt32LE(14));
}

/** El tipo sale de los BYTES. */
export function sniffFileKind(data: Buffer): FileKind {
  if (data.length >= 5 && data.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  // Algunos PDF traen basura antes de la cabecera (hasta 1 KB).
  if (data.subarray(0, 1024).includes("%PDF-")) return "pdf";
  if (isImageBytes(data)) return "imagen";
  if (looksLikeZip(data)) {
    try {
      const kind = sniffOfficeKind(listZip(data).map((e) => e.name));
      return kind === "otro_zip" ? "zip" : kind;
    } catch {
      return "zip";
    }
  }
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) return "ole";
  const container = sniffVideoContainer(data);
  if (container === "mov" || container === "matroska") return "video";
  if (container === "imagen_no_soportada") return "imagen"; // HEIC/HEIF/AVIF: se convierten en el lector
  if (container === "audio") return "audio";
  if (data.length >= 3 && data.subarray(0, 3).toString("latin1") === "ID3") return "audio";
  if (data.length >= 4 && ["OggS", "fLaC"].includes(data.subarray(0, 4).toString("latin1"))) return "audio";
  if (looksLikeTextBytes(data)) return "texto";
  return "otro";
}

/* ---------- lectores por tipo ---------- */

async function understandImage(data: Buffer, deadlineAt: number): Promise<Insight> {
  let r: Awaited<ReturnType<typeof ocrBest>>;
  try {
    r = await ocrBest(data, deadlineAt);
  } catch (err) {
    if (err instanceof DeadlineError) throw err;
    return buildEmptyInsight("imagen", "ilegible", "No se pudo abrir la imagen (dañada, demasiado grande o formato no compatible).", []);
  }
  if (!r) return buildEmptyInsight("imagen", "ilegible", "No se pudo leer el texto de la imagen.", ["El lector de texto no respondió."]);
  const media: MediaInfo = { width: r.width, height: r.height };
  const notes = [`Imagen ${r.format.toUpperCase()} de ${r.width}×${r.height} px.`];
  if (!r.readable) {
    notes.push("No se encontró texto legible: puede ser una foto sin texto. El sistema no describe lo que se ve en la foto.");
    return buildEmptyInsight("imagen", "sin_texto", "Imagen sin texto legible.", notes, media);
  }
  notes.push(`Texto leído por OCR con ${Math.round(r.confidence)}% de confianza${r.confidence < 70 ? " (puede traer errores)" : ""}.`);
  return buildTextInsight("imagen", r.text, notes, media);
}

async function understandPdf(data: Buffer, deadlineAt: number): Promise<Insight> {
  let parser: Awaited<ReturnType<typeof openPdfParser>>;
  try {
    parser = await openPdfParser(data);
  } catch (err) {
    return pdfFailure(err);
  }
  try {
    assertBeforeDeadline(deadlineAt);
    let result: Awaited<ReturnType<typeof parser.getText>>;
    try {
      result = await parser.getText({ first: MAX_PDF_PAGES });
    } catch (err) {
      return pdfFailure(err);
    }
    const total = result.total || result.pages.length;
    const pagesRead = Math.min(total, MAX_PDF_PAGES);
    const media: MediaInfo = { pagesRead, pagesTotal: total };
    const notes: string[] = [];
    if (total > MAX_PDF_PAGES) notes.push(`El PDF tiene ${total} páginas: se leyeron las primeras ${MAX_PDF_PAGES}.`);
    const text = normalizeText(result.text ?? "");
    if (text.replace(/\s/g, "").length >= 40) return buildTextInsight("pdf", text, notes, media);

    // Sin texto: PDF escaneado. Se dibujan las primeras páginas y se pasan por el OCR.
    const ocrPages = Math.min(total || 1, OCR_PDF_PAGES);
    const shots = await parser.getScreenshot({ first: ocrPages, scale: 2 });
    const chunks: string[] = [];
    let failed = false;
    for (const page of shots.pages) {
      assertBeforeDeadline(deadlineAt);
      const r = await recognize(Buffer.from(page.data));
      if (!r) {
        failed = true;
        continue;
      }
      const cleaned = cleanOcrText(r.text);
      if (looksReadable(cleaned, r.confidence)) chunks.push(cleaned);
    }
    const joined = normalizeText(chunks.join("\n\n"));
    if (!joined) {
      notes.push(failed ? "El lector de texto no respondió." : "No se encontró texto legible en las páginas escaneadas.");
      return buildEmptyInsight("pdf", failed ? "ilegible" : "sin_texto", failed ? "No se pudo leer el PDF escaneado." : "PDF sin texto legible.", notes, media);
    }
    notes.push(`PDF escaneado: se ${ocrPages === 1 ? "leyó con OCR la primera página" : `leyeron con OCR las primeras ${ocrPages} páginas`}${total > ocrPages ? ` (de ${total})` : ""}.`);
    return buildTextInsight("pdf", joined, notes, media);
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

function pdfFailure(err: unknown): Insight {
  const name = (err as { name?: string })?.name ?? "";
  const msg = err instanceof Error ? err.message : String(err);
  if (/password/i.test(name) || /password/i.test(msg)) {
    return buildEmptyInsight("pdf", "ilegible", "El PDF está protegido con contraseña.", ["No se puede leer sin la contraseña."]);
  }
  console.warn("[documentos] PDF ilegible:", msg);
  return buildEmptyInsight("pdf", "ilegible", "El PDF está dañado o no se pudo abrir.", []);
}

function understandXlsx(data: Buffer): Insight {
  const { sheets, notes } = readXlsx(data);
  const nonEmpty = sheets.filter((s) => s.rows.length);
  if (!nonEmpty.length) return buildEmptyInsight("xlsx", "sin_texto", "Libro de Excel sin datos.", notes);
  const main = [...nonEmpty].sort((a, b) => b.rows.length - a.rows.length)[0];
  if (!main) return buildEmptyInsight("xlsx", "sin_texto", "Libro de Excel sin datos.", notes);
  return buildTableInsight("xlsx", main.rows, {
    notes,
    sheetName: main.name,
    otherSheets: nonEmpty.filter((s) => s !== main).map((s) => ({ name: s.name, rows: s.rows.length })),
  });
}

function understandDocx(data: Buffer): Insight {
  const doc = readDocx(data);
  const notes: string[] = [];
  if (doc.tables.length) notes.push(`El documento trae ${doc.tables.length} tabla${doc.tables.length === 1 ? "" : "s"}.`);
  if (doc.truncated) notes.push("El documento es muy largo: se leyó solo el principio.");
  return buildTextInsight("docx", doc.text, notes);
}

function understandText(data: Buffer, fileName: string | null): Insight {
  const notes: string[] = [];
  let slice = data;
  if (data.length > MAX_TEXT_BYTES) {
    slice = data.subarray(0, MAX_TEXT_BYTES);
    notes.push("El archivo es muy grande: se leyó solo el principio.");
  }
  const text = decodeTextBuffer(slice);
  if (!text.trim()) return buildEmptyInsight("texto", "sin_texto", "Archivo de texto vacío.", notes);
  const ext = path.extname(fileName ?? "").toLowerCase();
  const insight = buildTextInsight("texto", ext === ".tsv" ? text.replace(/\r/g, "") : text, notes);
  return insight;
}

/* ---------- punto único ---------- */

const UNSUPPORTED: Partial<Record<FileKind, string>> = {
  zip: "Es un archivo comprimido o un formato que el sistema no abre.",
  ole: "Es un documento de Office antiguo (.doc/.xls/.ppt): el sistema lee .docx, .xlsx y PDF.",
  audio: "Es un audio; las notas de voz se atienden aparte.",
  imagen_no_soportada: "Es una imagen en un formato que el sistema no lee que no se pudo abrir.",
  otro: "Es un formato que el sistema no sabe leer.",
};

export type UnderstandOptions = { deadlineAt?: number };

/**
 * Archivo → qué es y qué datos trae. Siempre devuelve un Insight: si no se pudo, `status: "ilegible"` con el motivo.
 */
export async function understandFile(data: Buffer, fileName?: string | null, opts: UnderstandOptions = {}): Promise<Insight> {
  try {
    if (data.byteLength === 0) return buildEmptyInsight("texto", "ilegible", "El archivo está vacío.");
    const kind = sniffFileKind(data);
    const isVideo = kind === "video";
    if (data.byteLength > (isVideo ? MAX_VIDEO_BYTES : MAX_DOC_BYTES)) {
      const mb = isVideo ? MAX_VIDEO_BYTES / 1048576 : MAX_DOC_BYTES / 1048576;
      return buildEmptyInsight(isVideo ? "video" : "texto", "ilegible", `El archivo pesa más de ${mb} MB y no se leyó.`);
    }
    const deadlineAt = opts.deadlineAt ?? Date.now() + readBudgetMs(isVideo);
    const budget = Math.max(1000, deadlineAt - Date.now());
    switch (kind) {
      case "texto":
        return understandText(data, fileName ?? null);
      case "pdf":
        return await withTimeout(heavyQueue.run(() => understandPdf(data, deadlineAt)), budget);
      case "imagen":
        return await withTimeout(heavyQueue.run(() => understandImage(data, deadlineAt)), budget);
      case "video":
        return await withTimeout(
          heavyQueue.run(() => readVideo(data, sniffVideoContainer(data) as VideoContainer, deadlineAt)),
          budget
        );
      case "xlsx":
        return await withTimeout(heavyQueue.run(async () => understandXlsx(data)), budget);
      case "docx":
        return await withTimeout(heavyQueue.run(async () => understandDocx(data)), budget);
      default:
        return buildEmptyInsight("texto", "ilegible", UNSUPPORTED[kind] ?? "No se pudo leer este archivo.");
    }
  } catch (err) {
    if (err instanceof DeadlineError) {
      return buildEmptyInsight("texto", "ilegible", "La lectura tardó demasiado y se canceló.", ["El archivo es muy pesado o el sistema está ocupado."]);
    }
    if (err instanceof QueueFullError) {
      return buildEmptyInsight("texto", "ilegible", "El sistema está leyendo muchos archivos a la vez y este no alcanzó turno.", ["Se puede volver a mandar en unos minutos."]);
    }
    if (err instanceof OfficeError || err instanceof ZipError) {
      return buildEmptyInsight("texto", "ilegible", `No se pudo abrir el archivo: ${err.message}`);
    }
    console.warn("[documentos] no se pudo entender el archivo:", err instanceof Error ? err.message : err);
    return buildEmptyInsight("texto", "ilegible", "No se pudo leer este archivo.");
  }
}
