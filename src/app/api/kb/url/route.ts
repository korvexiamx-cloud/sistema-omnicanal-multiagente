import { reindexEntry } from "@/server/kb/chunks";
import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { ExtractError, extractUrlText } from "@/server/kb/extract";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  url: z.string().trim().url().max(2000),
});

/**
 * 019 — Agrega una página web como fuente del KB: se descarga y extrae el
 * texto AL CREARLA (no en cada turno), igual que el PDF. Tiene resync manual
 * (`POST /api/kb/[id]/sync`) para releerla si cambió.
 */
export const POST = withCapability("agent_catalog", async (session, req: Request) => {
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;

  let content: string;
  try {
    content = await extractUrlText(body.data.url);
  } catch (err) {
    if (err instanceof ExtractError) return apiError(422, "extract_failed", err.message);
    throw err;
  }

  const db = getDb();
  const inserted = await db
    .insert(schema.kbEntry)
    .values({
      id: newId("kbEntry"),
      organizationId: session.organizationId,
      kind: "url",
      content,
      sourceUrl: body.data.url,
      syncStatus: "ok",
      lastSyncedAt: new Date(),
    })
    .returning();
  if (!inserted[0]) return apiError(500, "internal", "No se pudo crear");
  await reindexEntry(session.organizationId, inserted[0].id, content);
  return Response.json({ entry: inserted[0] }, { status: 201 });
});
