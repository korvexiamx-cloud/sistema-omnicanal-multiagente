import { eq } from "drizzle-orm";
import { apiError, withCapability, withPage } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { catalogDisabledResponse, catalogEnabled } from "@/server/catalog/flag";
import { itemExists, listMedia, MediaError, prepareMedia, readUploadBody, removeAllOfKind, replaceMediaOfKind } from "@/server/catalog/media";
import { readMediaFile } from "@/server/whatsapp/media";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Params = { params: Promise<{ id: string }> };

async function loadItem(organizationId: string, id: string) {
  const rows = await getDb()
    .select()
    .from(schema.catalogItem)
    .where(scoped(schema.catalogItem.organizationId, organizationId, eq(schema.catalogItem.id, id)))
    .limit(1);
  return rows[0] ?? null;
}

/** El video «principal» = el PRIMER video de la multimedia del artículo. Ruta autenticada. */
export const GET = withPage("catalog", async (session, _req: Request, ctx: Params) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const { id } = await ctx.params;
  if (!(await itemExists(session.organizationId, id))) return apiError(404, "not_found", "Artículo no encontrado");
  const first = (await listMedia(session.organizationId, id)).find((r) => r.kind === "video");
  if (!first) return apiError(404, "not_found", "Sin video");
  try {
    const buf = await readMediaFile(session.organizationId, first.assetId);
    return new Response(new Uint8Array(buf), {
      headers: { "content-type": first.mime, "x-content-type-options": "nosniff", "cache-control": "private, max-age=300" },
    });
  } catch {
    return apiError(404, "not_found", "Sin video");
  }
});

/**
 * Sube/reemplaza EL video (el formulario de alta lo sigue usando): reemplaza
 * todos los videos del artículo por este. Se comprime SIEMPRE al formato que
 * acepta WhatsApp. Varios videos con orden: `/api/catalog/[id]/media`.
 */
export const PUT = withCapability("agent_catalog", async (session, req: Request, ctx: Params) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const { id } = await ctx.params;
  if (!(await itemExists(session.organizationId, id))) return apiError(404, "not_found", "Artículo no encontrado");
  try {
    const file = await prepareMedia(await readUploadBody(req));
    if (file.kind !== "video") return apiError(422, "unsupported", "Aquí va un video.");
    await replaceMediaOfKind(session.organizationId, id, file);
  } catch (err) {
    if (err instanceof MediaError) return apiError(err.status, err.code, err.message);
    throw err;
  }
  return Response.json({ item: await loadItem(session.organizationId, id) });
});

export const DELETE = withCapability("agent_catalog", async (session, _req: Request, ctx: Params) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  const { id } = await ctx.params;
  if (!(await itemExists(session.organizationId, id))) return apiError(404, "not_found", "Artículo no encontrado");
  await removeAllOfKind(session.organizationId, id, "video");
  return Response.json({ item: await loadItem(session.organizationId, id) });
});
