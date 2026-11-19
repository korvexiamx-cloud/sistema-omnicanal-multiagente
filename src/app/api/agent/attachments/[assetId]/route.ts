import { apiError, withPage } from "@/lib/api";
import { ATTACHMENT_FILE_PREFIX, sniffAttachmentMime } from "@/lib/message-attachments";
import { readMediaFile } from "@/server/whatsapp/media";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ assetId: string }> };

/** El archivo adjunto, para la vista previa en pantalla. Solo de esta organización y solo ids `cmf-…`. */
export const GET = withPage("agent", async (session, _req: Request, ctx: Params) => {
  const { assetId } = await ctx.params;
  if (!assetId.startsWith(ATTACHMENT_FILE_PREFIX) || !/^[A-Za-z0-9_-]{6,40}$/.test(assetId.slice(ATTACHMENT_FILE_PREFIX.length))) {
    return apiError(404, "not_found", "Archivo no encontrado");
  }
  try {
    const buf = await readMediaFile(session.organizationId, assetId);
    const mime = sniffAttachmentMime(buf) ?? "application/octet-stream";
    return new Response(new Uint8Array(buf), {
      headers: {
        "content-type": mime,
        "x-content-type-options": "nosniff",
        "content-disposition": "inline",
        "cache-control": "private, max-age=300",
      },
    });
  } catch {
    return apiError(404, "not_found", "Archivo no encontrado");
  }
});
