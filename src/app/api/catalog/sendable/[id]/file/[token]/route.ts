import { eq } from "drizzle-orm";
import { apiError, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { catalogDisabledResponse, catalogEnabled } from "@/server/catalog/flag";
import { listMedia } from "@/server/catalog/media";
import { readMediaFile } from "@/server/whatsapp/media";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; token: string }> };

/**
 * Un archivo del artículo para la VISTA PREVIA de la Bandeja. Basta el permiso de contestar mensajes (la ruta del
 * Catálogo exige la página Catálogo, que quien atiende chats puede no tener). `token` = id de la fila de multimedia, o
 * `image` / `video` para los artículos de antes con una sola foto o video.
 */
export const GET = withCapability("messages", async (session, _req: Request, ctx: Params) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const { id, token } = await ctx.params;
  let assetId: string | null = null;
  let mime: string | null = null;
  const row = (await listMedia(session.organizationId, id)).find((r) => r.id === token);
  if (row) {
    assetId = row.assetId;
    mime = row.mime;
  } else if (token === "image" || token === "video") {
    const item = (
      await getDb()
        .select()
        .from(schema.catalogItem)
        .where(scoped(schema.catalogItem.organizationId, session.organizationId, eq(schema.catalogItem.id, id)))
        .limit(1)
    )[0];
    if (item) {
      assetId = token === "image" ? `catalog-${item.id}` : `catalog-${item.id}-video`;
      mime = token === "image" ? item.imageMime : item.videoMime;
    }
  }
  if (!assetId || !mime) return apiError(404, "not_found", "Archivo no encontrado");
  try {
    const buf = await readMediaFile(session.organizationId, assetId);
    return new Response(new Uint8Array(buf), {
      headers: { "content-type": mime, "x-content-type-options": "nosniff", "cache-control": "private, max-age=300" },
    });
  } catch {
    return apiError(404, "not_found", "Archivo no encontrado");
  }
});
