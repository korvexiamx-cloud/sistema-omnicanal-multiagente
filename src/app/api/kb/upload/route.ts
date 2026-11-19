import { reindexEntry } from "@/server/kb/chunks";
import { apiError, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { ExtractError, extractPdfText } from "@/server/kb/extract";
import { saveKbFile } from "@/server/kb/storage";

export const dynamic = "force-dynamic";

const MAX_BYTES = 20 * 1024 * 1024; // 20 MB

/**
 * 019 — Sube un PDF como fuente del KB (multipart: campo `file`). Se
 * extrae el texto al subir (no en cada turno) y se guarda en `content`,
 * igual que un bloque libre — así `renderKb` no necesita saber de PDFs.
 */
export const POST = withCapability("agent_catalog", async (session, req: Request) => {
  const form = await req.formData().catch(() => null);
  if (!form) return apiError(400, "invalid", "Se esperaba multipart/form-data");

  const file = form.get("file");
  if (!(file instanceof File)) return apiError(422, "invalid", "Falta el archivo (campo `file`)");
  if (file.type && file.type !== "application/pdf" && !file.name?.toLowerCase().endsWith(".pdf")) {
    return apiError(415, "unsupported_type", "Solo se aceptan archivos PDF");
  }
  if (file.size > MAX_BYTES) {
    return apiError(413, "too_large", "El PDF excede el límite de 20 MB");
  }

  const data = Buffer.from(await file.arrayBuffer());
  let content: string;
  try {
    content = await extractPdfText(data);
  } catch (err) {
    if (err instanceof ExtractError) return apiError(422, "extract_failed", err.message);
    throw err;
  }

  const db = getDb();
  const id = newId("kbEntry");
  const storagePath = await saveKbFile(session.organizationId, id, data);

  const inserted = await db
    .insert(schema.kbEntry)
    .values({
      id,
      organizationId: session.organizationId,
      kind: "pdf",
      content,
      fileName: file.name || "documento.pdf",
      storagePath,
      syncStatus: "ok",
      lastSyncedAt: new Date(),
    })
    .returning();
  if (!inserted[0]) return apiError(500, "internal", "No se pudo crear");
  await reindexEntry(session.organizationId, id, content);
  return Response.json({ entry: inserted[0] }, { status: 201 });
});
