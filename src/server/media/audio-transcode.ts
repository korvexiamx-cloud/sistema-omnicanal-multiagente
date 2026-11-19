import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * Pasa una nota de voz grabada en el navegador (Chrome la deja en WebM/Opus, que WhatsApp rechaza) a Ogg/Opus mono, el
 * formato de las notas de voz. Usa el mismo ffmpeg del contenedor que ya comprime videos; si no está, el error lo dice
 * en vez de mandar un archivo que Meta va a rechazar.
 */

export class AudioTranscodeError extends Error {}

const TIMEOUT_MS = 60_000;

export async function toVoiceOgg(input: Buffer): Promise<Buffer<ArrayBuffer>> {
  const dir = await mkdtemp(path.join(tmpdir(), "crm-voice-"));
  const inputPath = path.join(dir, "input");
  const outputPath = path.join(dir, "output.ogg");
  try {
    await writeFile(inputPath, input);
    await new Promise<void>((resolve, reject) => {
      let proc;
      try {
        proc = spawn(
          "ffmpeg",
          ["-y", "-i", inputPath, "-vn", "-c:a", "libopus", "-b:a", "32k", "-ar", "48000", "-ac", "1", "-f", "ogg", outputPath],
          { stdio: ["ignore", "ignore", "pipe"] }
        );
      } catch (err) {
        reject(new AudioTranscodeError(`No se pudo ejecutar ffmpeg: ${(err as Error).message}`));
        return;
      }
      let stderr = "";
      proc.stderr.on("data", (d: Buffer) => {
        stderr += d.toString();
      });
      const timer = setTimeout(() => {
        proc.kill("SIGKILL");
        reject(new AudioTranscodeError("La nota de voz tardó demasiado en procesarse"));
      }, TIMEOUT_MS);
      proc.on("error", (err) => {
        clearTimeout(timer);
        reject(new AudioTranscodeError(`No se pudo ejecutar ffmpeg: ${err.message}`));
      });
      proc.on("close", (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new AudioTranscodeError(stderr.trim().slice(-300) || `ffmpeg salió con código ${code}`));
      });
    });
    return Buffer.from(await readFile(outputPath));
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => null);
  }
}
