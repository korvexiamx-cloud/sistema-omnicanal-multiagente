import { reindexEntry } from "@/server/kb/chunks";
import { apiError, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { ExtractError } from "@/server/kb/extract";
import { extractCsvText } from "@/server/kb/csv";

export const dynamic = "force-dynamic";

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB: el texto que cabe en el prompt es mucho menor

/**
 * Sube un CSV como fuente del KB (multipart: campo `file`). Igual que el PDF:
 * se convierte a texto al subir y queda en `content`, así `renderKb` no
 * distingue la fuente. El archivo original no se conserva.
 */
export const POST = withCapability("agent_catalog", async (session, req: Request) => {
  const form = await req.formData().catch(() => null);
  if (!form) return apiError(400, "invalid", "Se esperaba multipart/form-data");

  const file = form.get("file");
  if (!(file instanceof File)) return apiError(422, "invalid", "Falta el archivo (campo `file`)");
  if (!file.name?.toLowerCase().endsWith(".csv") && file.type !== "text/csv") {
    return apiError(415, "unsupported_type", "Solo se aceptan archivos CSV");
  }
  if (file.size > MAX_BYTES) {
    return apiError(413, "too_large", "El CSV excede el límite de 2 MB");
  }

  let content: string;
  try {
    content = extractCsvText(Buffer.from(await file.arrayBuffer()));
  } catch (err) {
    if (err instanceof ExtractError) return apiError(422, "extract_failed", err.message);
    throw err;
  }

  const inserted = await getDb()
    .insert(schema.kbEntry)
    .values({
      id: newId("kbEntry"),
      organizationId: session.organizationId,
      kind: "csv",
      content,
      fileName: file.name || "datos.csv",
      syncStatus: "ok",
      lastSyncedAt: new Date(),
    })
    .returning();
  if (!inserted[0]) return apiError(500, "internal", "No se pudo crear");
  await reindexEntry(session.organizationId, inserted[0].id, content);
  return Response.json({ entry: inserted[0] }, { status: 201 });
});
