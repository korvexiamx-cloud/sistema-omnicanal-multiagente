import { deflateRawSync, inflateRawSync } from "node:zlib";

/**
 * Lector (y escritor mínimo para pruebas) de ZIP, sin dependencias: lo que necesitan XLSX y DOCX. Pensado para recibir
 * archivos HOSTILES del cliente:
 *  - lee el directorio central (no confía en las cabeceras locales) y solo abre las entradas que se le piden;
 *  - topes de cantidad de entradas, bytes por entrada y bytes totales, medidos al DESCOMPRIMIR (`maxOutputLength`), no
 *    por lo que el archivo dice de sí mismo: una «bomba» de compresión se corta en el tope;
 *  - rechaza entradas cifradas y ZIP64 (no se usan en documentos de oficina normales);
 *  - nunca escribe a disco: los nombres solo son llaves de un Map.
 * Todo error es un `ZipError` con mensaje legible.
 */

export class ZipError extends Error {}

export type ZipLimits = {
  maxEntries: number;
  /** Bytes descomprimidos por entrada. */
  maxEntryBytes: number;
  /** Bytes descomprimidos sumando todas las entradas abiertas. */
  maxTotalBytes: number;
};

export const DEFAULT_ZIP_LIMITS: ZipLimits = {
  maxEntries: 2000,
  maxEntryBytes: 24 * 1024 * 1024,
  maxTotalBytes: 64 * 1024 * 1024,
};

export type ZipEntryInfo = {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  offset: number;
  encrypted: boolean;
};

const SIG_EOCD = 0x06054b50;
const SIG_CEN = 0x02014b50;
const SIG_LOC = 0x04034b50;

export function looksLikeZip(data: Buffer): boolean {
  return data.length >= 4 && data.readUInt32LE(0) === SIG_LOC;
}

/** Directorio central: nombre y datos de cada entrada, sin descomprimir nada. */
export function listZip(data: Buffer, limits: ZipLimits = DEFAULT_ZIP_LIMITS): ZipEntryInfo[] {
  if (data.length < 22) throw new ZipError("El archivo no es un ZIP válido.");
  // El registro de fin está en los últimos 22 bytes + comentario (hasta 65535).
  let eocd = -1;
  const stop = Math.max(0, data.length - 22 - 65535);
  for (let i = data.length - 22; i >= stop; i--) {
    if (data.readUInt32LE(i) === SIG_EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError("El archivo no es un ZIP válido (falta el directorio central).");
  const total = data.readUInt16LE(eocd + 10);
  const cenSize = data.readUInt32LE(eocd + 12);
  const cenOffset = data.readUInt32LE(eocd + 16);
  if (total === 0xffff || cenSize === 0xffffffff || cenOffset === 0xffffffff) {
    throw new ZipError("ZIP64 no está soportado.");
  }
  if (total > limits.maxEntries) throw new ZipError(`El ZIP trae demasiadas entradas (${total}).`);
  if (cenOffset + cenSize > data.length) throw new ZipError("El directorio central del ZIP está dañado.");

  const out: ZipEntryInfo[] = [];
  let p = cenOffset;
  for (let n = 0; n < total; n++) {
    if (p + 46 > data.length || data.readUInt32LE(p) !== SIG_CEN) throw new ZipError("El directorio central del ZIP está dañado.");
    const flags = data.readUInt16LE(p + 8);
    const method = data.readUInt16LE(p + 10);
    const compressedSize = data.readUInt32LE(p + 20);
    const uncompressedSize = data.readUInt32LE(p + 24);
    const nameLen = data.readUInt16LE(p + 28);
    const extraLen = data.readUInt16LE(p + 30);
    const commentLen = data.readUInt16LE(p + 32);
    const offset = data.readUInt32LE(p + 42);
    if (p + 46 + nameLen > data.length) throw new ZipError("El directorio central del ZIP está dañado.");
    const utf8 = (flags & 0x0800) !== 0;
    const name = data.toString(utf8 ? "utf8" : "latin1", p + 46, p + 46 + nameLen);
    out.push({ name, method, compressedSize, uncompressedSize, offset, encrypted: (flags & 0x0001) !== 0 });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/** Descomprime UNA entrada respetando el tope (la medida real, no la declarada). */
function inflateEntry(data: Buffer, e: ZipEntryInfo, maxBytes: number): Buffer {
  if (e.encrypted) throw new ZipError(`La entrada «${e.name}» está cifrada.`);
  if (e.offset + 30 > data.length || data.readUInt32LE(e.offset) !== SIG_LOC) {
    throw new ZipError(`La entrada «${e.name}» está dañada.`);
  }
  const nameLen = data.readUInt16LE(e.offset + 26);
  const extraLen = data.readUInt16LE(e.offset + 28);
  const start = e.offset + 30 + nameLen + extraLen;
  const end = start + e.compressedSize;
  if (end > data.length) throw new ZipError(`La entrada «${e.name}» está incompleta.`);
  const raw = data.subarray(start, end);
  if (e.method === 0) {
    if (raw.length > maxBytes) throw new ZipError(`La entrada «${e.name}» excede el tope de tamaño.`);
    return Buffer.from(raw);
  }
  if (e.method !== 8) throw new ZipError(`La entrada «${e.name}» usa una compresión no soportada.`);
  try {
    // maxOutputLength corta la expansión: lanza RangeError si se pasa.
    return inflateRawSync(raw, { maxOutputLength: maxBytes });
  } catch (err) {
    if (err instanceof RangeError || (err as { code?: string }).code === "ERR_BUFFER_TOO_LARGE") {
      throw new ZipError(`La entrada «${e.name}» se expande más del tope permitido (posible bomba de compresión).`);
    }
    throw new ZipError(`La entrada «${e.name}» no se pudo descomprimir.`);
  }
}

/**
 * Abre las entradas que cumplan `want` (por nombre). Devuelve nombre → bytes. El tope total se aplica sobre lo
 * realmente descomprimido.
 */
export function readZip(
  data: Buffer,
  want: (name: string) => boolean,
  limits: ZipLimits = DEFAULT_ZIP_LIMITS
): Map<string, Buffer> {
  const entries = listZip(data, limits);
  const out = new Map<string, Buffer>();
  let total = 0;
  for (const e of entries) {
    if (e.name.endsWith("/") || !want(e.name)) continue;
    const buf = inflateEntry(data, e, Math.min(limits.maxEntryBytes, limits.maxTotalBytes - total));
    total += buf.length;
    out.set(e.name, buf);
  }
  return out;
}

/* ---------- escritor mínimo (pruebas y fixtures) ---------- */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = (CRC_TABLE[(c ^ (buf[i] as number)) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Arma un ZIP (con o sin compresión). Sirve para generar fixtures de XLSX/DOCX en las pruebas. */
export function writeZip(files: { name: string; data: Buffer | string; deflate?: boolean }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const raw = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, "utf8");
    const name = Buffer.from(f.name, "utf8");
    const deflate = f.deflate !== false;
    const comp = deflate ? deflateRawSync(raw) : raw;
    const crc = crc32(raw);
    const loc = Buffer.alloc(30);
    loc.writeUInt32LE(SIG_LOC, 0);
    loc.writeUInt16LE(20, 4);
    loc.writeUInt16LE(0x0800, 6);
    loc.writeUInt16LE(deflate ? 8 : 0, 8);
    loc.writeUInt32LE(crc, 14);
    loc.writeUInt32LE(comp.length, 18);
    loc.writeUInt32LE(raw.length, 22);
    loc.writeUInt16LE(name.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(SIG_CEN, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(deflate ? 8 : 0, 10);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(comp.length, 20);
    cen.writeUInt32LE(raw.length, 24);
    cen.writeUInt16LE(name.length, 28);
    cen.writeUInt32LE(offset, 42);
    locals.push(loc, name, comp);
    centrals.push(cen, name);
    offset += 30 + name.length + comp.length;
  }
  const cenBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(SIG_EOCD, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cenBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cenBuf, end]);
}
