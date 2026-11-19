import { rm } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { apiError, withCapability, withPage } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { mediaFilePath, readMediaFile, saveMediaFile } from "@/server/whatsapp/media";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const MAX_DOC_BYTES = 15 * 1024 * 1024;

function assetId(entryId: string): string {
  return `kb-${entryId}-doc`;
}

async function findOwnEntry(organizationId: string, id: string) {
  const rows = await getDb()
    .select({
      id: schema.kbEntry.id,
      kind: schema.kbEntry.kind,
      docName: schema.kbEntry.docName,
    })
    .from(schema.kbEntry)
    .where(
      scoped(schema.kbEntry.organizationId, organizationId, eq(schema.kbEntry.id, id))
    )
    .limit(1);
  return rows[0] ?? null;
}

/** El PDF adjunto de la entrada. Ruta autenticada, no pública. */
export const GET = withPage("agent", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const entry = await findOwnEntry(session.organizationId, id);
  if (!entry?.docName) return apiError(404, "not_found", "Sin PDF");
  try {
    const buf = await readMediaFile(session.organizationId, assetId(id));
    return new Response(new Uint8Array(buf), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(entry.docName)}`,
        "x-content-type-options": "nosniff",
        "cache-control": "private, max-age=300",
      },
    });
  } catch {
    return apiError(404, "not_found", "Sin PDF");
  }
});

/**
 * Subir/reemplazar el PDF. Cuerpo crudo; el nombre viaja URL-encoded en
 * `x-file-name`. Se valida por bytes (`%PDF-`), nunca por el content-type.
 */
export const PUT = withCapability("agent_catalog", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const entry = await findOwnEntry(session.organizationId, id);
  if (!entry) return apiError(404, "not_found", "Entrada no encontrada");
  if (entry.kind !== "qa") {
    return apiError(422, "unsupported", "Solo las entradas de pregunta/respuesta admiten PDF");
  }

  const raw = Buffer.from(await req.arrayBuffer());
  if (raw.byteLength === 0) return apiError(422, "empty", "No llegó ningún archivo");
  if (raw.byteLength > MAX_DOC_BYTES) {
    return apiError(413, "too_large", `El PDF no puede pasar de ${MAX_DOC_BYTES / (1024 * 1024)} MB`);
  }
  if (raw.subarray(0, 5).toString("latin1") !== "%PDF-") {
    return apiError(422, "unsupported", "El archivo no es un PDF válido");
  }

  let name = "documento.pdf";
  try {
    const header = req.headers.get("x-file-name");
    if (header) name = decodeURIComponent(header);
  } catch {
    // nombre por defecto
  }
  name = name.replace(/[\\/\r\n]/g, "_").slice(0, 120) || "documento.pdf";
  if (!/\.pdf$/i.test(name)) name += ".pdf";

  await saveMediaFile(session.organizationId, assetId(id), raw);
  const updated = await getDb()
    .update(schema.kbEntry)
    .set({ docName: name, updatedAt: new Date() })
    .where(
      scoped(schema.kbEntry.organizationId, session.organizationId, eq(schema.kbEntry.id, id))
    )
    .returning();
  if (!updated[0]) return apiError(500, "internal", "No se pudo guardar");
  return Response.json({ entry: updated[0] });
});

export const DELETE = withCapability("agent_catalog", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const entry = await findOwnEntry(session.organizationId, id);
  if (!entry) return apiError(404, "not_found", "Entrada no encontrada");

  const updated = await getDb()
    .update(schema.kbEntry)
    .set({ docName: null, updatedAt: new Date() })
    .where(
      scoped(schema.kbEntry.organizationId, session.organizationId, eq(schema.kbEntry.id, id))
    )
    .returning();
  await rm(mediaFilePath(session.organizationId, assetId(id)), { force: true }).catch(
    () => null
  );
  if (!updated[0]) return apiError(500, "internal", "No se pudo actualizar");
  return Response.json({ entry: updated[0] });
});
