import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import {
  buildEmptyInsight,
  buildTextInsight,
  type Insight,
  type MediaInfo,
} from "@/lib/doc-insight";
import { ocrBest } from "@/server/documents/ocr";
import { assertBeforeDeadline, DeadlineError } from "@/server/documents/queue";

/**
 * Lectura de VIDEOS sin IA: ffprobe da duración, resolución y si trae audio; ffmpeg saca hasta 8 fotogramas repartidos
 * en el video; cada uno pasa por el OCR local; se descartan los negros y los repetidos y se une el texto sin líneas
 * duplicadas. NO describe lo que se ve ni transcribe el audio (eso sería IA): un video sin texto en pantalla se
 * registra como tal.
 *
 * Seguridad: `execFile` con argumentos (nunca shell), plazos duros por proceso, el contenedor se decide por los BYTES
 * y se FUERZA con `-f` (un «video» que en realidad sea una lista HLS/concat no puede hacer que ffmpeg lea otros
 * archivos o URLs), `-protocol_whitelist file` y un directorio temporal propio que siempre se borra.
 */

const run = promisify(execFile);

export const MAX_ANALYZED_SECONDS = 180;
export const MAX_FRAMES = 8;
const PROBE_TIMEOUT_MS = 15_000;
const FRAME_TIMEOUT_MS = 20_000;

export type VideoContainer = "mov" | "matroska";

/** Demuxers que se fuerzan con -f (nombres de ffmpeg). */
const DEMUXER: Record<VideoContainer, string> = { mov: "mov,mp4,m4a,3gp,3g2,mj2", matroska: "matroska,webm" };

/** Tipo de contenedor de video por los primeros bytes; null si no es un video que aceptemos. */
export function sniffVideoContainer(data: Buffer): VideoContainer | "imagen_no_soportada" | "audio" | null {
  if (data.length >= 12 && data.subarray(4, 8).toString("latin1") === "ftyp") {
    const brand = data.subarray(8, 12).toString("latin1");
    if (/^(heic|heix|hevc|hevx|mif1|msf1|avif|avis)$/.test(brand)) return "imagen_no_soportada";
    if (/^(M4A |M4B |F4A )$/.test(brand)) return "audio";
    return "mov";
  }
  if (data.length >= 4 && data[0] === 0x1a && data[1] === 0x45 && data[2] === 0xdf && data[3] === 0xa3) return "matroska";
  return null;
}

type ProbeStream = {
  codec_type?: string;
  width?: number;
  height?: number;
  duration?: string;
  tags?: { rotate?: string };
  side_data_list?: { rotation?: number }[];
  disposition?: { attached_pic?: number };
};

export type VideoProbe = { durationSec: number; width: number; height: number; hasAudio: boolean };

async function probe(file: string, container: VideoContainer): Promise<VideoProbe | null> {
  try {
    const { stdout } = await run(
      "ffprobe",
      ["-v", "error", "-protocol_whitelist", "file", "-f", DEMUXER[container], "-print_format", "json", "-show_format", "-show_streams", file],
      { timeout: PROBE_TIMEOUT_MS, maxBuffer: 2 * 1024 * 1024, killSignal: "SIGKILL" }
    );
    const json = JSON.parse(stdout) as { format?: { duration?: string }; streams?: ProbeStream[] };
    const streams = json.streams ?? [];
    const video = streams.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic);
    if (!video) return null;
    const dur = Number(json.format?.duration ?? video.duration ?? 0);
    const rotation = Math.abs(Number(video.tags?.rotate ?? video.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0)) % 180;
    const w = video.width ?? 0;
    const h = video.height ?? 0;
    return {
      durationSec: Number.isFinite(dur) && dur > 0 ? dur : 0,
      width: rotation === 90 ? h : w,
      height: rotation === 90 ? w : h,
      hasAudio: streams.some((s) => s.codec_type === "audio"),
    };
  } catch (err) {
    if ((err as { code?: string }).code === "ENOENT") throw new Error("ffprobe no está disponible en el servidor");
    return null;
  }
}

/** Instantes (s) donde sacar fotogramas: repartidos por la parte analizada, nunca pegados al final. */
export function frameTimes(durationSec: number): number[] {
  const span = Math.min(durationSec, MAX_ANALYZED_SECONDS);
  if (span <= 0) return [0];
  const n = Math.max(1, Math.min(MAX_FRAMES, Math.round(span / 3)));
  return Array.from({ length: n }, (_, i) => Math.round(((i + 0.5) / n) * span * 100) / 100);
}

async function extractFrame(file: string, container: VideoContainer, t: number, out: string): Promise<boolean> {
  try {
    await run(
      "ffmpeg",
      [
        "-nostdin", "-v", "error", "-protocol_whitelist", "file", "-f", DEMUXER[container], "-ss", String(t), "-i", file,
        "-an", "-sn", "-dn", "-frames:v", "1", "-vf", "scale='min(1280,iw)':-2", "-y", out,
      ],
      { timeout: FRAME_TIMEOUT_MS, maxBuffer: 1024 * 1024, killSignal: "SIGKILL" }
    );
    return true;
  } catch (err) {
    if ((err as { code?: string }).code === "ENOENT") throw new Error("ffmpeg no está disponible en el servidor");
    return false;
  }
}

/** Huella de 64 bits (diferencias entre vecinos de una miniatura 9×8) para saber si dos fotogramas son casi iguales. */
async function frameHash(png: Buffer): Promise<{ hash: bigint; flat: boolean }> {
  const stats = await sharp(png, { failOn: "none" }).stats();
  const maxStdev = Math.max(...stats.channels.map((c) => c.stdev));
  const { data } = await sharp(png, { failOn: "none" }).grayscale().resize(9, 8, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
  let hash = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      hash = (hash << 1n) | ((data[y * 9 + x] ?? 0) > (data[y * 9 + x + 1] ?? 0) ? 1n : 0n);
    }
  }
  return { hash, flat: maxStdev < 4 };
}

function hamming(a: bigint, b: bigint): number {
  let x = a ^ b;
  let n = 0;
  while (x) {
    n += Number(x & 1n);
    x >>= 1n;
  }
  return n;
}

const key = (line: string) => line.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Une el texto de varios fotogramas sin repetir renglones (ni los contenidos dentro de otro más largo). */
export function mergeFrameTexts(texts: string[]): string {
  const seen: string[] = [];
  const out: string[] = [];
  for (const t of texts) {
    for (const line of t.split("\n").map((l) => l.trim()).filter(Boolean)) {
      const k = key(line);
      if (k.length < 3) continue;
      if (seen.some((s) => s === k || (k.length >= 10 && s.includes(k)))) continue;
      seen.push(k);
      out.push(line);
    }
  }
  return out.join("\n");
}

function secondsLabel(s: number): string {
  const r = Math.round(s);
  return r >= 60 ? `${Math.floor(r / 60)} min ${r % 60} s` : `${r} s`;
}

export async function readVideo(data: Buffer, container: VideoContainer, deadlineAt: number): Promise<Insight> {
  const dir = await mkdtemp(path.join(tmpdir(), "vocero-lectura-"));
  try {
    const file = path.join(dir, "entrada");
    await writeFile(file, data);
    assertBeforeDeadline(deadlineAt);
    const info = await probe(file, container);
    if (!info) {
      return buildEmptyInsight("video", "ilegible", "No se pudo abrir el video (formato dañado o no compatible).", ["El archivo no se pudo leer como video."]);
    }
    const media: MediaInfo = { width: info.width, height: info.height, durationSec: info.durationSec, hasAudio: info.hasAudio };
    const notes: string[] = [];
    if (info.hasAudio) notes.push("El video trae audio; el sistema no lo transcribe.");
    if (info.durationSec > MAX_ANALYZED_SECONDS) notes.push(`Solo se analizaron los primeros ${MAX_ANALYZED_SECONDS / 60} minutos del video.`);

    const times = frameTimes(info.durationSec);
    const texts: string[] = [];
    const confidences: number[] = [];
    const hashes: bigint[] = [];
    let processed = 0;
    let usable = 0;
    let partial = false;
    for (let i = 0; i < times.length; i++) {
      if (Date.now() + 6_000 > deadlineAt) {
        partial = true;
        break;
      }
      const out = path.join(dir, `f${i}.png`);
      if (!(await extractFrame(file, container, times[i] as number, out))) continue;
      const png = await readFile(out).catch(() => null);
      await rm(out, { force: true });
      if (!png) continue;
      processed++;
      let fh: { hash: bigint; flat: boolean };
      try {
        fh = await frameHash(png);
      } catch {
        continue;
      }
      if (fh.flat || hashes.some((h) => hamming(h, fh.hash) <= 3)) continue;
      hashes.push(fh.hash);
      usable++;
      try {
        const ocr = await ocrBest(png, deadlineAt, { retry: false });
        if (ocr && ocr.readable) {
          texts.push(ocr.text);
          confidences.push(ocr.confidence);
        }
      } catch (err) {
        if (err instanceof DeadlineError) {
          partial = true;
          break;
        }
      }
    }
    media.frames = processed;
    if (partial) notes.push("Lectura parcial: se acabó el tiempo antes de revisar todos los fotogramas.");
    const label = `Video de ${secondsLabel(info.durationSec)}`;
    const merged = mergeFrameTexts(texts);
    if (!merged || merged.replace(/\s/g, "").length < 10) {
      notes.push(usable ? "No se encontró texto legible en los fotogramas revisados." : "No se pudo sacar ningún fotograma útil del video.");
      return buildEmptyInsight("video", "sin_texto", `${label} sin texto legible.`, notes, media);
    }
    const insight = buildTextInsight("video", merged, notes, media);
    const mean = confidences.reduce((a, b) => a + b, 0) / confidences.length;
    insight.notes.push(`Texto leído por OCR de ${texts.length} fotograma${texts.length === 1 ? "" : "s"} (confianza media ${Math.round(mean)}%${mean < 70 ? ", puede traer errores" : ""}).`);
    insight.summary = `${label} con texto en pantalla · ${insight.summary}`;
    return insight;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
