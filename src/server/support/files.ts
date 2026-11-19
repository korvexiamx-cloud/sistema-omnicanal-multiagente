import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getEnv } from "@/lib/env";
import { processAttachments } from "@/server/team-chat/files";

/** Adjuntos del chat de soporte: mismas validaciones que el chat de equipo (por contenido, reducidas), carpeta propia. */

export { ChatFileError as SupportFileError } from "@/server/team-chat/files";
export type SupportProcessed = Awaited<ReturnType<typeof processAttachments>>;
export const processSupportFiles = processAttachments;

function dir(organizationId: string, messageId: string): string {
  return path.join(getEnv().MEDIA_DIR, organizationId, "support", path.basename(messageId));
}

export async function saveSupportFiles(organizationId: string, messageId: string, processed: SupportProcessed): Promise<void> {
  if (processed.length === 0) return;
  const d = dir(organizationId, messageId);
  await mkdir(d, { recursive: true });
  for (const p of processed) await writeFile(path.join(d, path.basename(p.attachment.id)), p.data);
}

export async function readSupportFile(organizationId: string, messageId: string, fileId: string): Promise<Buffer | null> {
  try {
    return await readFile(path.join(dir(organizationId, messageId), path.basename(fileId)));
  } catch {
    return null;
  }
}
