import { reindexEntry } from "@/server/kb/chunks";
import { eq } from "drizzle-orm";
import { apiError, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { scoped } from "@/lib/db/tenant";
import { ExtractError, extractUrlText } from "@/server/kb/extract";
import { NocodbError, syncNocodbTable } from "@/server/kb/nocodb";
import { nocodbDisabledResponse, nocodbEnabled } from "@/server/kb/flag";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** 019 — Re-trae una fuente "url" o "nocodb" y refresca su `content`. */
export const POST = withCapability("agent_catalog", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.kbEntry)
    .where(scoped(schema.kbEntry.organizationId, session.organizationId, eq(schema.kbEntry.id, id)))
    .limit(1);
  const entry = rows[0];
  if (!entry) return apiError(404, "not_found", "Entrada no encontrada");

  if (entry.kind === "url") {
    if (!entry.sourceUrl) return apiError(422, "invalid", "Entrada sin URL fuente");
    try {
      const content = await extractUrlText(entry.sourceUrl);
      const updated = await db
        .update(schema.kbEntry)
        .set({ content, syncStatus: "ok", syncError: null, lastSyncedAt: new Date(), updatedAt: new Date() })
        .where(eq(schema.kbEntry.id, id))
        .returning();
      await reindexEntry(session.organizationId, id, content);
      return Response.json({ entry: updated[0] });
    } catch (err) {
      const message = err instanceof ExtractError ? err.message : "No se pudo actualizar la página";
      await db
        .update(schema.kbEntry)
        .set({ syncStatus: "error", syncError: message, updatedAt: new Date() })
        .where(eq(schema.kbEntry.id, id));
      return apiError(422, "sync_failed", message);
    }
  }

  if (entry.kind === "nocodb") {
    if (!nocodbEnabled()) return nocodbDisabledResponse();
    const sourceRows = await db
      .select()
      .from(schema.kbNocodbSource)
      .where(eq(schema.kbNocodbSource.kbEntryId, id))
      .limit(1);
    const source = sourceRows[0];
    if (!source) return apiError(404, "not_found", "Conexión NocoDB no encontrada");
    try {
      const apiToken = decryptSecret({ cipher: source.apiTokenCipher, iv: source.apiTokenIv, tag: source.apiTokenTag });
      // 020 — tabla grande (`searchOnly`): solo se PRUEBA la conexión, el
      // contenido estático no se toca — la búsqueda real ocurre en vivo.
      const synced = await syncNocodbTable({
        baseUrl: source.baseUrl,
        tableId: source.tableId,
        viewId: source.viewId,
        apiToken,
      });
      const content = source.searchOnly ? entry.content : synced.content;
      const updated = await db
        .update(schema.kbEntry)
        .set({
          content,
          syncStatus: "ok",
          syncError: null,
          lastSyncedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(schema.kbEntry.id, id))
        .returning();
      // Tabla en vivo: el contenido no cambia y no hay fragmentos; si se cargó, se vuelve a trocear.
      if (!source.searchOnly) await reindexEntry(session.organizationId, id, content);
      return Response.json({ entry: updated[0] });
    } catch (err) {
      const message = err instanceof NocodbError ? err.message : "No se pudo sincronizar con NocoDB";
      await db
        .update(schema.kbEntry)
        .set({ syncStatus: "error", syncError: message, updatedAt: new Date() })
        .where(eq(schema.kbEntry.id, id));
      return apiError(422, "sync_failed", message);
    }
  }

  return apiError(422, "invalid", "Esta entrada no tiene fuente que sincronizar");
});
