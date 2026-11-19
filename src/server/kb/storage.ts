import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { getEnv } from "@/lib/env";

/**
 * 019 — Disco local para archivos del knowledge base (PDFs subidos), mismo
 * volumen que `MEDIA_DIR` (constitución II: sin S3/R2). Carpeta propia
 * `kb/` dentro para no mezclar con adjuntos de WhatsApp.
 */

function assertSafeSegment(s: string): void {
  if (!/^[\w.-]+$/.test(s)) throw new Error(`segmento de ruta inválido: ${s}`);
}

function kbFilePath(organizationId: string, entryId: string): string {
  assertSafeSegment(organizationId);
  assertSafeSegment(entryId);
  return path.join(getEnv().MEDIA_DIR, organizationId, "kb", entryId);
}

export async function saveKbFile(
  organizationId: string,
  entryId: string,
  data: Buffer
): Promise<string> {
  const file = kbFilePath(organizationId, entryId);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
  return path.join(organizationId, "kb", entryId); // ruta relativa persistida en BD
}

export async function deleteKbFile(organizationId: string, entryId: string): Promise<void> {
  await unlink(kbFilePath(organizationId, entryId)).catch(() => null);
}
