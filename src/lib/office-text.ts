import { readZip, ZipError, type ZipLimits } from "@/lib/zip-lite";

/**
 * Texto y tablas de archivos de Office modernos (XLSX y DOCX) leyendo el ZIP y su XML con código propio: sin
 * dependencias, sin ejecutar nada del archivo (macros, fórmulas, vínculos externos NO se tocan; de una fórmula solo se
 * toma el valor ya calculado que guardó Excel). Pensado para archivos de clientes: topes de filas, columnas, celdas y
 * caracteres; cualquier fallo es un `OfficeError` con mensaje legible.
 */

export class OfficeError extends Error {}

export const OFFICE_LIMITS: ZipLimits = { maxEntries: 600, maxEntryBytes: 24 * 1024 * 1024, maxTotalBytes: 48 * 1024 * 1024 };
const MAX_ROWS_PER_SHEET = 5000;
const MAX_COLS = 120;
const MAX_CELLS_TOTAL = 250_000;
const MAX_SHEETS = 12;
const MAX_DOCX_CHARS = 250_000;
const MAX_CELL_CHARS = 2000;

export type OfficeKind = "xlsx" | "docx" | "otro_zip";

/** Mira los NOMBRES internos del ZIP (no la extensión) para saber qué es. */
export function sniffOfficeKind(names: string[]): OfficeKind {
  if (names.includes("xl/workbook.xml")) return "xlsx";
  if (names.includes("word/document.xml")) return "docx";
  return "otro_zip";
}

/* ---------- XML mínimo ---------- */

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[e.toLowerCase()] ?? "";
  });
}

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(tag);
  return m ? decodeXml(m[2] ?? m[3] ?? "") : null;
}

function utf8(buf: Buffer | undefined): string {
  if (!buf) return "";
  const s = buf.toString("utf8");
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
}

/* ---------- XLSX ---------- */

export type SheetData = { name: string; rows: string[][]; truncated: boolean };
export type XlsxResult = { sheets: SheetData[]; notes: string[] };

function colIndex(ref: string): number {
  const letters = /^[A-Za-z]+/.exec(ref)?.[0]?.toUpperCase() ?? "";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function sharedStrings(xml: string): string[] {
  const out: string[] = [];
  const re = /<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const inner = (m[1] ?? "").replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
    let text = "";
    const t = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    for (let tm = t.exec(inner); tm; tm = t.exec(inner)) text += decodeXml(tm[1] ?? "");
    out.push(text);
    if (out.length > 500_000) break;
  }
  return out;
}

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57]);

/** ¿El formato de número (texto) de Excel es de fecha? Ignora lo que va entre comillas o corchetes. */
function isDateFormat(code: string): boolean {
  const cleaned = code.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "").replace(/\\./g, "");
  return /[dmyhs]/i.test(cleaned) && !/^[#0?,.%\s;eE+-]*$/.test(cleaned);
}

/** Índice de estilo → ¿es fecha? */
function dateStyles(stylesXml: string): Set<number> {
  const custom = new Map<number, string>();
  const nf = /<numFmt\b[^>]*>/g;
  for (let m = nf.exec(stylesXml); m; m = nf.exec(stylesXml)) {
    const id = Number(attr(m[0], "numFmtId"));
    const code = attr(m[0], "formatCode");
    if (Number.isFinite(id) && code) custom.set(id, code);
  }
  const out = new Set<number>();
  const block = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml)?.[1] ?? "";
  const xf = /<xf\b[^>]*?(?:\/>|>)/g;
  let i = 0;
  for (let m = xf.exec(block); m; m = xf.exec(block)) {
    const id = Number(attr(m[0], "numFmtId"));
    if (BUILTIN_DATE_FORMATS.has(id) || (custom.has(id) && isDateFormat(custom.get(id) as string))) out.add(i);
    i++;
  }
  return out;
}

function serialToDate(serial: number, system1904: boolean): string | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) return null;
  const base = Date.UTC(1899, 11, 30) + (system1904 ? 1462 * 86400000 : 0);
  const d = new Date(base + Math.floor(serial) * 86400000);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getUTCFullYear()}`;
}

/** 0.1+0.2 guardado como 0.30000000000000004 se ve como 0.3; los enteros quedan enteros. */
function cleanNumber(raw: string): string {
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  return String(Number(n.toPrecision(12)));
}

function resolveTarget(target: string): string {
  const t = target.replace(/^\/+/, "");
  return target.startsWith("/") ? t : `xl/${t.replace(/^\.\//, "")}`;
}

export function readXlsx(data: Buffer, limits: ZipLimits = OFFICE_LIMITS): XlsxResult {
  let files: Map<string, Buffer>;
  try {
    files = readZip(
      data,
      (n) =>
        n === "xl/workbook.xml" ||
        n === "xl/_rels/workbook.xml.rels" ||
        n === "xl/sharedStrings.xml" ||
        n === "xl/styles.xml" ||
        /^xl\/worksheets\/[^/]+\.xml$/.test(n),
      limits
    );
  } catch (err) {
    if (err instanceof ZipError) throw new OfficeError(err.message);
    throw err;
  }
  const workbook = utf8(files.get("xl/workbook.xml"));
  if (!workbook) throw new OfficeError("El archivo de Excel no trae su libro (workbook.xml).");
  const notes: string[] = [];
  const rels = new Map<string, string>();
  const relRe = /<Relationship\b[^>]*>/g;
  const relXml = utf8(files.get("xl/_rels/workbook.xml.rels"));
  for (let m = relRe.exec(relXml); m; m = relRe.exec(relXml)) {
    const id = attr(m[0], "Id");
    const target = attr(m[0], "Target");
    if (id && target) rels.set(id, resolveTarget(target));
  }
  const strings = sharedStrings(utf8(files.get("xl/sharedStrings.xml")));
  const dates = dateStyles(utf8(files.get("xl/styles.xml")));
  const system1904 = /<workbookPr\b[^>]*date1904\s*=\s*"(1|true)"/i.test(workbook);

  const sheetTags = workbook.match(/<sheet\b[^>]*>/g) ?? [];
  const sheets: SheetData[] = [];
  let cellBudget = MAX_CELLS_TOTAL;
  for (const tag of sheetTags.slice(0, MAX_SHEETS)) {
    const name = attr(tag, "name") ?? `Hoja ${sheets.length + 1}`;
    const state = attr(tag, "state");
    if (state === "hidden" || state === "veryHidden") {
      notes.push(`Se omitió la hoja oculta «${name}».`);
      continue;
    }
    const rid = attr(tag, "r:id") ?? attr(tag, "id");
    const path = rid ? rels.get(rid) : undefined;
    const xml = path ? utf8(files.get(path)) : "";
    if (!xml) continue;
    const rows: string[][] = [];
    let truncated = false;
    const rowRe = /<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g;
    for (let rm = rowRe.exec(xml); rm; rm = rowRe.exec(xml)) {
      if (rows.length >= MAX_ROWS_PER_SHEET || cellBudget <= 0) {
        truncated = true;
        break;
      }
      const inner = rm[1] ?? "";
      const line: string[] = [];
      const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
      for (let cm = cellRe.exec(inner); cm; cm = cellRe.exec(inner)) {
        const head = cm[1] ?? "";
        const body = cm[2] ?? "";
        const ref = attr(head, "r");
        const idx = ref ? colIndex(ref) : line.length;
        if (idx < 0 || idx >= MAX_COLS) continue;
        const type = attr(head, "t");
        const style = Number(attr(head, "s") ?? -1);
        let value = "";
        const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1];
        if (type === "s") value = strings[Number(v)] ?? "";
        else if (type === "inlineStr") {
          const t = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
          for (let tm = t.exec(body); tm; tm = t.exec(body)) value += decodeXml(tm[1] ?? "");
        } else if (type === "b") value = v === "1" ? "VERDADERO" : "FALSO";
        else if (type === "e") value = "";
        else if (v !== undefined) {
          const raw = decodeXml(v).trim();
          if (type === "str") value = raw;
          else if (dates.has(style) && Number.isFinite(Number(raw))) value = serialToDate(Number(raw), system1904) ?? cleanNumber(raw);
          else value = cleanNumber(raw);
        }
        value = value.replace(/\s+/g, " ").trim().slice(0, MAX_CELL_CHARS);
        while (line.length < idx) line.push("");
        line[idx] = value;
        cellBudget--;
      }
      if (line.some((c) => c !== "")) rows.push(line);
    }
    sheets.push({ name, rows, truncated });
    if (truncated) notes.push(`La hoja «${name}» es muy larga: se leyeron solo las primeras ${rows.length} filas.`);
  }
  if (sheetTags.length > MAX_SHEETS) notes.push(`El libro tiene ${sheetTags.length} hojas: se leyeron las primeras ${MAX_SHEETS}.`);
  return { sheets, notes };
}

/* ---------- DOCX ---------- */

export type DocxResult = { text: string; tables: string[][][]; paragraphs: number; truncated: boolean };

type TableState = { rows: string[][]; row: string[] | null; cell: string[] | null };

export function readDocx(data: Buffer, limits: ZipLimits = OFFICE_LIMITS): DocxResult {
  let files: Map<string, Buffer>;
  try {
    files = readZip(data, (n) => n === "word/document.xml", limits);
  } catch (err) {
    if (err instanceof ZipError) throw new OfficeError(err.message);
    throw err;
  }
  const xml = utf8(files.get("word/document.xml"));
  if (!xml) throw new OfficeError("El archivo de Word no trae su contenido (document.xml).");

  const out: string[] = [];
  const tables: string[][][] = [];
  const stack: TableState[] = [];
  let para = "";
  let paragraphs = 0;
  let size = 0;
  let truncated = false;

  const push = (line: string) => {
    if (truncated) return;
    if (size + line.length > MAX_DOCX_CHARS) {
      truncated = true;
      return;
    }
    out.push(line);
    size += line.length + 1;
  };
  const renderRows = (rows: string[][]) => rows.map((r) => r.join(" | ")).filter((l) => l.replace(/[|\s]/g, "") !== "");

  const tok = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<(\/?)w:(tbl|tr|tc|p)(?:\s[^>]*)?(\/?)>|<w:(tab|br|cr)\b[^>]*\/?>/g;
  for (let m = tok.exec(xml); m; m = tok.exec(xml)) {
    if (m[1] !== undefined) {
      para += decodeXml(m[1]);
      continue;
    }
    if (m[5]) {
      para += m[5] === "tab" ? "\t" : "\n";
      continue;
    }
    const closing = m[2] === "/";
    const self = m[4] === "/";
    const name = m[3];
    const cur = stack[stack.length - 1];
    const open = !closing;
    if (name === "tbl") {
      if (open && !self) stack.push({ rows: [], row: null, cell: null });
      else if (closing) {
        const t = stack.pop();
        if (t) {
          const lines = renderRows(t.rows);
          if (stack.length) {
            const parent = stack[stack.length - 1] as TableState;
            if (lines.length) parent.cell?.push(lines.join("; "));
          } else {
            tables.push(t.rows);
            lines.forEach(push);
          }
        }
      }
    } else if (name === "tr") {
      if (cur && open && !self) cur.row = [];
      else if (cur && closing) {
        if (cur.row) cur.rows.push(cur.row);
        cur.row = null;
      }
    } else if (name === "tc") {
      if (cur && open && !self) cur.cell = [];
      else if (cur && closing) {
        cur.row?.push((cur.cell ?? []).join(" ").replace(/\s+/g, " ").trim().slice(0, MAX_CELL_CHARS));
        cur.cell = null;
      }
    } else if (name === "p") {
      if (open) {
        para = "";
        if (self) closePara();
      } else closePara();
    }
  }
  function closePara() {
    const text = para.replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").trim();
    para = "";
    paragraphs++;
    const cur = stack[stack.length - 1];
    if (cur?.cell) {
      if (text) cur.cell.push(text);
    } else if (text) push(text);
  }
  return { text: out.join("\n"), tables, paragraphs, truncated };
}
