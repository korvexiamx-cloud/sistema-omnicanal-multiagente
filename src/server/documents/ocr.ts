import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { cleanOcrText, looksReadable } from "@/lib/doc-insight";
import { assertBeforeDeadline } from "@/server/documents/queue";

/**
 * OCR local con Tesseract en WASM (idioma español incluido en `@tesseract.js-data/spa`: SIN descargas en ejecución,
 * nada sale del servidor) y preproceso con sharp. Un solo worker, que se apaga a los 2 min sin uso (pesa ~100 MB).
 * Las llamadas se serializan desde `heavyQueue` (quien lee un archivo ya tiene su turno).
 */

const OCR_TIMEOUT_MS = 30_000;
const MAX_PIXELS = 120_000_000;

type OcrWorker = {
  setParameters: (params: Record<string, string>) => Promise<unknown>;
  recognize: (img: Buffer) => Promise<{ data: { text: string; confidence: number } }>;
  terminate: () => Promise<unknown>;
};

let workerPromise: Promise<OcrWorker> | null = null;
/** Quien está esperando al worker (arranque o un reconocimiento): si el worker avisa de un error, se les rechaza. */
const failers = new Set<(e: Error) => void>();
const INIT_TIMEOUT_MS = 25_000;

function failAll(err: unknown): void {
  const e = err instanceof Error ? err : new Error(String(err));
  for (const f of [...failers]) f(e);
}

/** Espera `p` pero se rinde si el worker reporta un error o pasa `ms` (tesseract.js a veces NO rechaza: se queda colgado). */
function guarded<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  let fail: ((e: Error) => void) | undefined;
  const stop = new Promise<never>((_, reject) => {
    fail = reject;
    failers.add(reject);
    timer = setTimeout(() => reject(new Error(`${label}: tiempo agotado`)), ms);
  });
  return Promise.race([p, stop]).finally(() => {
    if (timer) clearTimeout(timer);
    if (fail) failers.delete(fail);
  });
}
let idleTimer: NodeJS.Timeout | null = null;

const LANG_FILE = "spa.traineddata.gz";
const LANG_REL = path.join("@tesseract.js-data", "spa", "4.0.0_best_int");

/**
 * Carpeta con el idioma español de Tesseract (viene en el paquete: SIN descargas en ejecución). Se busca a mano desde la
 * carpeta de trabajo hacia arriba —en desarrollo, en un monorepo/worktree y en el `standalone` de producción—, también
 * dentro del almacén de pnpm. NO se usa `createRequire(...).resolve()`: webpack lo reescribe a un id de módulo (una ruta
 * relativa que no existe en dev, un número en producción).
 */
export function langPath(): string {
  const fromEnv = process.env.OCR_LANG_PATH;
  if (fromEnv) return fromEnv;
  const here = process.cwd();
  for (let dir = here, prev = ""; dir !== prev; prev = dir, dir = path.dirname(dir)) {
    const direct = path.join(dir, "node_modules", LANG_REL);
    if (existsSync(path.join(direct, LANG_FILE))) return direct;
    try {
      const store = path.join(dir, "node_modules", ".pnpm");
      const hit = readdirSync(store).find((n) => n.startsWith("@tesseract.js-data+spa@"));
      if (hit) {
        const viaStore = path.join(store, hit, "node_modules", LANG_REL);
        if (existsSync(path.join(viaStore, LANG_FILE))) return viaStore;
      }
    } catch {
      /* sin almacén pnpm en este nivel */
    }
  }
  return path.join(here, "node_modules", LANG_REL);
}

async function getWorker(): Promise<OcrWorker> {
  if (!workerPromise) {
    const creating = (async () => {
      const { createWorker } = await import("tesseract.js");
      const worker = (await createWorker("spa", 1, {
        langPath: langPath(),
        gzip: true,
        cacheMethod: "none",
        // Por defecto tesseract.js LANZA el error del worker desde un evento: en producción eso tumba el proceso.
        errorHandler: (err: unknown) => {
          console.warn("[ocr] error del worker:", err instanceof Error ? err.message : err);
          failAll(err);
        },
      })) as unknown as OcrWorker;
      // Las imágenes generadas (capturas, fotogramas, páginas de PDF) no traen resolución: sin esto Tesseract avisa y adivina.
      await worker.setParameters({ user_defined_dpi: "300" }).catch(() => undefined);
      return worker;
    })();
    // Si el arranque falla o se cuelga, el worker a medias se descarta para que el siguiente archivo reintente.
    const started = guarded(creating, INIT_TIMEOUT_MS, "arranque del OCR");
    workerPromise = started;
    started.catch(() => {
      if (workerPromise === started) workerPromise = null;
      void creating.then((w) => w.terminate()).catch(() => undefined);
    });
  }
  return workerPromise;
}

function discardWorker(): void {
  const p = workerPromise;
  workerPromise = null;
  void p?.then((w) => w.terminate()).catch(() => {});
}

function scheduleIdleShutdown(): void {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(discardWorker, 120_000);
  idleTimer.unref?.();
}

/** Apaga el worker de inmediato (pruebas y cierre del proceso). */
export function shutdownOcr(): void {
  if (idleTimer) clearTimeout(idleTimer);
  discardWorker();
}

export type OcrResult = { text: string; confidence: number };

/** Un reconocimiento sobre un PNG/JPEG ya preparado. null si el OCR falló (el worker se descarta). */
export async function recognize(image: Buffer): Promise<OcrResult | null> {
  try {
    const worker = await getWorker();
    const result = await guarded(worker.recognize(image), OCR_TIMEOUT_MS, "reconocimiento");
    scheduleIdleShutdown();
    return { text: result.data.text ?? "", confidence: result.data.confidence ?? 0 };
  } catch (err) {
    console.warn("[ocr] falló:", err instanceof Error ? err.message : err);
    // Un worker colgado se descarta; el siguiente archivo crea otro.
    discardWorker();
    return null;
  }
}

/** BMP sin compresión (24/32 bits, hacia arriba o hacia abajo) → RGBA. null si no es uno que sepamos leer. */
function decodeBmp(d: Buffer): { data: Buffer; width: number; height: number } | null {
  if (d.length < 54 || d.subarray(0, 2).toString("latin1") !== "BM") return null;
  const offset = d.readUInt32LE(10);
  const headerSize = d.readUInt32LE(14);
  if (headerSize < 40) return null;
  const width = d.readInt32LE(18);
  const rawHeight = d.readInt32LE(22);
  const bits = d.readUInt16LE(28);
  const compression = d.readUInt32LE(30);
  const height = Math.abs(rawHeight);
  if (width <= 0 || !height || width * height > MAX_PIXELS / 4) return null;
  if (compression !== 0 && !(compression === 3 && bits === 32)) return null;
  if (bits !== 24 && bits !== 32) return null;
  const bpp = bits / 8;
  const stride = Math.ceil((width * bits) / 32) * 4;
  if (offset + stride * height > d.length) return null;
  const out = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const srcRow = offset + (rawHeight > 0 ? height - 1 - y : y) * stride;
    for (let x = 0; x < width; x++) {
      const s = srcRow + x * bpp;
      const o = (y * width + x) * 4;
      out[o] = d[s + 2] ?? 0;
      out[o + 1] = d[s + 1] ?? 0;
      out[o + 2] = d[s] ?? 0;
      out[o + 3] = 255;
    }
  }
  return { data: out, width, height };
}

/**
 * Lleva cualquier foto de mensajería a algo que sharp abre: BMP (que libvips no trae) y HEIC de iPhone (HEVC, que el
 * sharp precompilado no decodifica) se convierten a PNG; JPG/PNG/WebP/GIF/TIFF/AVIF pasan tal cual.
 */
async function toDecodable(data: Buffer): Promise<Buffer> {
  if (data.length >= 2 && data[0] === 0x42 && data[1] === 0x4d) {
    const bmp = decodeBmp(data);
    if (!bmp) throw new Error("BMP no compatible");
    return sharp(bmp.data, { raw: { width: bmp.width, height: bmp.height, channels: 4 } }).png().toBuffer();
  }
  try {
    await sharp(data, { failOn: "none", limitInputPixels: MAX_PIXELS }).metadata();
    return data;
  } catch (err) {
    const brand = data.length >= 12 ? data.subarray(4, 12).toString("latin1") : "";
    if (!/^ftyp(heic|heix|hevc|hevx|mif1|msf1)/.test(brand)) throw err;
    const decode = (await import("heic-decode")).default;
    const img = await decode({ buffer: data });
    if (img.width * img.height > MAX_PIXELS) throw new Error("imagen demasiado grande");
    return sharp(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength), {
      raw: { width: img.width, height: img.height, channels: 4 },
    })
      .png()
      .toBuffer();
  }
}

export type PreparedImage = { png: Buffer; alt: () => Promise<Buffer>; width: number; height: number; format: string };

/**
 * Mejora la foto para que el OCR lea mejor: gira por EXIF, grises, contraste y tamaño suficiente (ni diminuta ni
 * enorme). `alt()` da una segunda versión binarizada, para reintentar cuando la primera sale con poca confianza.
 */
export async function prepareForOcr(raw: Buffer): Promise<PreparedImage> {
  const data = await toDecodable(raw);
  const base = () => sharp(data, { failOn: "none", limitInputPixels: MAX_PIXELS });
  const meta = await base().metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (!width || !height) throw new Error("imagen sin dimensiones");
  // La orientación EXIF cambia lo que significan ancho y alto.
  const swapped = (meta.orientation ?? 1) >= 5;
  const w = swapped ? height : width;
  const h = swapped ? width : height;
  const longSide = Math.max(w, h);
  const targetLong = longSide < 1600 ? 1800 : longSide > 3000 ? 3000 : longSide;
  const scale = targetLong / longSide;
  const sized = () => {
    let p = base().rotate().flatten({ background: "#ffffff" }).grayscale();
    if (scale !== 1) p = p.resize({ width: Math.max(1, Math.round(w * scale)), kernel: "lanczos3" });
    return p;
  };
  const png = await sized().normalize().sharpen().png().toBuffer();
  return {
    png,
    alt: () => sized().normalize().median(1).threshold(150).png().toBuffer(),
    width: w,
    height: h,
    format: meta.format ?? "desconocido",
  };
}

/**
 * Prepara, lee y reintenta una vez (binarizada) si la confianza es baja; se queda con lo mejor. Devuelve el texto ya
 * limpio de ruido y si parece legible.
 */
export async function ocrBest(
  data: Buffer,
  deadlineAt: number,
  opts: { retry?: boolean } = {}
): Promise<{ text: string; confidence: number; readable: boolean; width: number; height: number; format: string } | null> {
  const prepared = await prepareForOcr(data);
  assertBeforeDeadline(deadlineAt);
  let best = await recognize(prepared.png);
  if (!best) return null;
  let text = cleanOcrText(best.text);
  if (opts.retry !== false && (!looksReadable(text, best.confidence) || best.confidence < 55) && Date.now() + 20_000 < deadlineAt) {
    const alt = await recognize(await prepared.alt());
    if (alt) {
      const altText = cleanOcrText(alt.text);
      if (altText.length * alt.confidence > text.length * best.confidence) {
        best = alt;
        text = altText;
      }
    }
  }
  return {
    text,
    confidence: best.confidence,
    readable: looksReadable(text, best.confidence),
    width: prepared.width,
    height: prepared.height,
    format: prepared.format,
  };
}
