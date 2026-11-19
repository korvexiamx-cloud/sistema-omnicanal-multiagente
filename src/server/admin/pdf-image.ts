import { deflateSync, inflateSync } from "node:zlib";

/**
 * Prepara una imagen (PNG o JPEG) para incrustarla en el PDF del estado de
 * cuenta, sin librerías: el build de Docker usa lockfile congelado y el núcleo
 * evita terceros.
 *
 * - JPEG: se incrusta tal cual (DCTDecode); solo se leen sus dimensiones.
 * - PNG: se decodifica (inflate + quitar filtros) a RGB de 8 bits, más un canal
 *   alfa aparte si lo trae (SMask), y se vuelve a comprimir (FlateDecode).
 *
 * SVG, ICO y WebP no se soportan: `prepareLogo` devuelve null y el PDF usa el
 * respaldo (la inicial de la marca sobre el acento).
 */

export type PdfImage = {
  width: number;
  height: number;
  /** Bytes del XObject de imagen principal. */
  data: Buffer;
  filter: "DCTDecode" | "FlateDecode";
  colorSpace: "DeviceRGB" | "DeviceGray";
  /** Canal alfa (8 bits, FlateDecode) para la SMask; null si es opaca. */
  alpha: Buffer | null;
};

/** Lado máximo aceptado de entrada. */
const MAX_SIDE = 4096;
/** Lado máximo incrustado: un logo no necesita más y el PDF pesa mucho menos. */
const TARGET_SIDE = 512;

export function prepareLogo(bytes: Buffer): PdfImage | null {
  try {
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return prepareJpeg(bytes);
    if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
      return preparePng(bytes);
    }
  } catch {
    return null;
  }
  return null;
}

function prepareJpeg(b: Buffer): PdfImage | null {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = b[i + 1]!;
    // Marcadores sin longitud.
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 || marker === 0xff) {
      i += marker === 0xff ? 1 : 2;
      continue;
    }
    const len = b.readUInt16BE(i + 2);
    // SOF0..SOF15 salvo DHT(C4), JPG(C8), DAC(CC)
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const height = b.readUInt16BE(i + 5);
      const width = b.readUInt16BE(i + 7);
      const comps = b[i + 9]!;
      if (!width || !height || width > MAX_SIDE || height > MAX_SIDE) return null;
      if (comps !== 1 && comps !== 3) return null; // CMYK: no soportado
      return {
        width,
        height,
        data: b,
        filter: "DCTDecode",
        colorSpace: comps === 1 ? "DeviceGray" : "DeviceRGB",
        alpha: null,
      };
    }
    i += 2 + len;
  }
  return null;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function preparePng(b: Buffer): PdfImage | null {
  let pos = 8;
  let width = 0;
  let height = 0;
  let depth = 0;
  let colorType = 0;
  let interlace = 0;
  let palette: Buffer | null = null;
  let trns: Buffer | null = null;
  const idat: Buffer[] = [];

  while (pos + 8 <= b.length) {
    const len = b.readUInt32BE(pos);
    const type = b.toString("latin1", pos + 4, pos + 8);
    const body = b.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      depth = body[8]!;
      colorType = body[9]!;
      interlace = body[12]!;
    } else if (type === "PLTE") palette = Buffer.from(body);
    else if (type === "tRNS") trns = Buffer.from(body);
    else if (type === "IDAT") idat.push(body);
    else if (type === "IEND") break;
    pos += 12 + len;
  }

  if (!width || !height || width > MAX_SIDE || height > MAX_SIDE) return null;
  if (interlace !== 0) return null; // Adam7 no soportado
  const channelsByType: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const channels = channelsByType[colorType];
  if (!channels) return null;
  if (colorType === 3 && !palette) return null;
  if (![1, 2, 4, 8, 16].includes(depth)) return null;

  const raw = inflateSync(Buffer.concat(idat));
  const bitsPerPixel = channels * depth;
  const bpp = Math.max(1, bitsPerPixel >> 3);
  const rowBytes = Math.ceil((width * bitsPerPixel) / 8);
  if (raw.length < height * (rowBytes + 1)) return null;

  // Quitar filtros fila por fila.
  const pixels = Buffer.alloc(height * rowBytes);
  for (let y = 0; y < height; y++) {
    const ft = raw[y * (rowBytes + 1)]!;
    const src = y * (rowBytes + 1) + 1;
    const dst = y * rowBytes;
    for (let x = 0; x < rowBytes; x++) {
      const rawByte = raw[src + x]!;
      const a = x >= bpp ? pixels[dst + x - bpp]! : 0;
      const up = y > 0 ? pixels[dst - rowBytes + x]! : 0;
      const c = y > 0 && x >= bpp ? pixels[dst - rowBytes + x - bpp]! : 0;
      let v: number;
      switch (ft) {
        case 0: v = rawByte; break;
        case 1: v = rawByte + a; break;
        case 2: v = rawByte + up; break;
        case 3: v = rawByte + ((a + up) >> 1); break;
        case 4: v = rawByte + paeth(a, up, c); break;
        default: return null;
      }
      pixels[dst + x] = v & 0xff;
    }
  }

  // A RGB8 (+ alfa8).
  const rgb = Buffer.alloc(width * height * 3);
  const hasAlpha = colorType === 4 || colorType === 6 || (colorType === 3 && trns !== null);
  const alpha = hasAlpha ? Buffer.alloc(width * height) : null;
  const sample = (row: number, index: number): number => {
    // `index`-ésima muestra de la fila, escalada a 8 bits.
    const base = row * rowBytes;
    if (depth === 8) return pixels[base + index]!;
    if (depth === 16) return pixels[base + index * 2]!;
    const perByte = 8 / depth;
    const byte = pixels[base + Math.floor(index / perByte)]!;
    const shift = 8 - depth * ((index % perByte) + 1);
    return (byte >> shift) & ((1 << depth) - 1);
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 3;
      const p = y * width + x;
      if (colorType === 2 || colorType === 6) {
        rgb[o] = sample(y, x * channels);
        rgb[o + 1] = sample(y, x * channels + 1);
        rgb[o + 2] = sample(y, x * channels + 2);
        if (alpha) alpha[p] = sample(y, x * channels + 3);
      } else if (colorType === 0 || colorType === 4) {
        let g = sample(y, x * channels);
        if (depth < 8) g = Math.round((g * 255) / ((1 << depth) - 1));
        rgb[o] = rgb[o + 1] = rgb[o + 2] = g;
        if (alpha) alpha[p] = sample(y, x * channels + 1);
      } else {
        const idx = sample(y, x);
        rgb[o] = palette![idx * 3] ?? 0;
        rgb[o + 1] = palette![idx * 3 + 1] ?? 0;
        rgb[o + 2] = palette![idx * 3 + 2] ?? 0;
        if (alpha) alpha[p] = trns![idx] ?? 255;
      }
    }
  }

  const small = downscale(rgb, alpha, width, height);
  return {
    width: small.width,
    height: small.height,
    data: deflateSync(small.rgb),
    filter: "FlateDecode",
    colorSpace: "DeviceRGB",
    alpha: small.alpha && small.alpha.some((v) => v !== 255) ? deflateSync(small.alpha) : null,
  };
}

/** Reduce por promedio de bloques hasta que el lado mayor no pase de TARGET_SIDE. */
function downscale(
  rgb: Buffer,
  alpha: Buffer | null,
  width: number,
  height: number
): { rgb: Buffer; alpha: Buffer | null; width: number; height: number } {
  const factor = Math.ceil(Math.max(width, height) / TARGET_SIDE);
  if (factor <= 1) return { rgb, alpha, width, height };
  const w = Math.max(1, Math.floor(width / factor));
  const h = Math.max(1, Math.floor(height / factor));
  const outRgb = Buffer.alloc(w * h * 3);
  const outAlpha = alpha ? Buffer.alloc(w * h) : null;
  const n = factor * factor;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let bl = 0;
      let a = 0;
      for (let dy = 0; dy < factor; dy++) {
        for (let dx = 0; dx < factor; dx++) {
          const p = (y * factor + dy) * width + (x * factor + dx);
          r += rgb[p * 3]!;
          g += rgb[p * 3 + 1]!;
          bl += rgb[p * 3 + 2]!;
          if (alpha) a += alpha[p]!;
        }
      }
      const o = y * w + x;
      outRgb[o * 3] = Math.round(r / n);
      outRgb[o * 3 + 1] = Math.round(g / n);
      outRgb[o * 3 + 2] = Math.round(bl / n);
      if (outAlpha) outAlpha[o] = Math.round(a / n);
    }
  }
  return { rgb: outRgb, alpha: outAlpha, width: w, height: h };
}
