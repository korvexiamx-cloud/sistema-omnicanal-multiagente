import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * Comprime CUALQUIER video de entrada (el .mov que sale de un iPhone, el .mp4
 * de un Android, lo que sea que grabe el celular del negocio o de su
 * cliente) a MP4 H.264/AAC bajo el tope que acepta WhatsApp — para que subir
 * un video sea "arrastra el archivo", nunca "primero comprímelo con ffmpeg".
 * El dueño del negocio no tiene por qué saber qué es un códec, y mucho menos
 * su cliente cuando el catálogo lo llena él.
 */

export class VideoTranscodeError extends Error {}

/**
 * 90s se quedaba corto para videos de celular de 20-25 MB: la pasada crf=26
 * sola podía tardar más que eso, matando el proceso a medio comprimir sin
 * que el usuario viera ningún error claro (solo "tardó demasiado").
 */
const TRANSCODE_TIMEOUT_MS = 240_000;

function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    let proc;
    try {
      proc = spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
    } catch (err) {
      reject(new VideoTranscodeError(`No se pudo ejecutar ffmpeg: ${(err as Error).message}`));
      return;
    }
    let stderr = "";
    proc.stderr.on("data", (d: Buffer) => {
      stderr += d.toString();
    });
    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      reject(new VideoTranscodeError("El video tardó demasiado en procesarse"));
    }, TRANSCODE_TIMEOUT_MS);
    proc.on("error", (err) => {
      clearTimeout(timer);
      reject(new VideoTranscodeError(`No se pudo ejecutar ffmpeg: ${err.message}`));
    });
    proc.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else {
        reject(
          new VideoTranscodeError(
            stderr.trim().slice(-500) || `ffmpeg salió con código ${code}`
          )
        );
      }
    });
  });
}

/**
 * Reintenta con más compresión (`crf` más alto) hasta caber en `maxBytes`.
 * Si ni con la pasada más agresiva cabe, se rinde con un mensaje accionable
 * (acortar el video) en vez de devolver algo que WhatsApp luego rechazaría.
 */
export async function compressVideo(input: Buffer, maxBytes: number): Promise<Buffer> {
  const dir = await mkdtemp(path.join(tmpdir(), "crm-video-"));
  const inputPath = path.join(dir, "input");
  const outputPath = path.join(dir, "output.mp4");
  try {
    await writeFile(inputPath, input);
    let lastSize = 0;
    for (const crf of [26, 30, 34]) {
      await runFfmpeg([
        "-y",
        "-i",
        inputPath,
        "-vcodec",
        "libx264",
        "-crf",
        String(crf),
        "-preset",
        "veryfast",
        "-acodec",
        "aac",
        "-b:a",
        "96k",
        "-vf",
        "scale='min(1280,iw)':-2",
        "-movflags",
        "+faststart",
        outputPath,
      ]);
      const output = await readFile(outputPath);
      lastSize = output.byteLength;
      if (output.byteLength <= maxBytes) return output;
    }
    throw new VideoTranscodeError(
      `El video sigue pesando ${Math.round(lastSize / (1024 * 1024))} MB incluso comprimido al máximo — ` +
        `acórtalo (dura menos) antes de subirlo, el límite es ${Math.round(maxBytes / (1024 * 1024))} MB`
    );
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => null);
  }
}
