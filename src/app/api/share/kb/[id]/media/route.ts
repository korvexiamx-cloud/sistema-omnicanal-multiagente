import { eq } from "drizzle-orm";
import { apiError, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { readMediaFile } from "@/server/whatsapp/media";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** El video o la imagen de una respuesta del Conocimiento para la VISTA PREVIA de «Compartir» (basta el permiso de contestar mensajes). */
export const GET = withCapability("messages", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const entry = (
    await getDb()
      .select({ mediaMime: schema.kbEntry.mediaMime })
      .from(schema.kbEntry)
      .where(scoped(schema.kbEntry.organizationId, session.organizationId, eq(schema.kbEntry.id, id)))
      .limit(1)
  )[0];
  if (!entry?.mediaMime) return apiError(404, "not_found", "Archivo no encontrado");
  try {
    const buf = await readMediaFile(session.organizationId, `kb-${id}`);
    return new Response(new Uint8Array(buf), {
      headers: { "content-type": entry.mediaMime, "x-content-type-options": "nosniff", "cache-control": "private, max-age=300" },
    });
  } catch {
    return apiError(404, "not_found", "Archivo no encontrado");
  }
});
