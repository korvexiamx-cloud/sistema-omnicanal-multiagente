import { apiError } from "@/lib/api";
import { findSupportAttachment } from "@/server/support/service";
import { readSupportFile } from "@/server/support/files";

/** Sirve un adjunto del chat de soporte. Los documentos siempre salen como descarga (nunca se interpretan en el navegador). */
export async function serveSupportFile(organizationId: string, messageId: string, fileId: string): Promise<Response> {
  const meta = await findSupportAttachment(organizationId, messageId, fileId);
  const bytes = meta ? await readSupportFile(organizationId, messageId, fileId) : null;
  if (!meta || !bytes) return apiError(404, "not_found", "Archivo no encontrado");
  const headers: Record<string, string> = {
    "content-type": meta.mime,
    "x-content-type-options": "nosniff",
    "cache-control": "private, max-age=300",
    "content-security-policy": "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'",
  };
  if (meta.kind === "file") headers["content-disposition"] = `attachment; filename*=UTF-8''${encodeURIComponent(meta.name)}`;
  return new Response(new Uint8Array(bytes), { headers });
}
