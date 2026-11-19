import { reindexEntry } from "@/server/kb/chunks";
import { assertPublicHost, ExtractError } from "@/server/kb/extract";
import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { encryptSecret } from "@/lib/crypto";
import { nocodbDisabledResponse, nocodbEnabled } from "@/server/kb/flag";
import { NocodbError, syncNocodbTable } from "@/server/kb/nocodb";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  baseUrl: z.string().trim().url().max(500),
  tableId: z.string().trim().min(1).max(200),
  viewId: z.string().trim().max(200).optional(),
  apiToken: z.string().trim().min(1).max(500),
  /** 020 — tabla grande: buscar en vivo por turno en vez de precargar filas al KB. */
  searchOnly: z.boolean().optional().default(false),
});

/**
 * 019 — Conecta una tabla NocoDB al KB (bandera `NOCODB`, conector opcional
 * de la constitución II). Prueba la conexión trayendo la tabla ANTES de
 * guardar nada (igual que WhatsApp/Zoom/Google: "Probar conexión" implícito
 * en el alta) y el token queda cifrado (AES-256-GCM, `lib/crypto`).
 */
export const POST = withCapability("agent_catalog", async (session, req: Request) => {
  if (!nocodbEnabled()) return nocodbDisabledResponse();

  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  // El servidor NocoDB tiene que ser público: el CRM no debe poder usarse para leer la red interna.
  try {
    const u = new URL(body.data.baseUrl);
    if (u.protocol !== "https:" && u.protocol !== "http:") throw new ExtractError("La URL debe empezar con http:// o https://");
    await assertPublicHost(u.hostname);
  } catch (err) {
    return apiError(422, "url_invalid", err instanceof ExtractError ? err.message : "La URL de NocoDB no es válida");
  }

  let content: string;
  if (body.data.searchOnly) {
    // 020 — tabla grande: solo se PRUEBA la conexión (una página chica), sin
    // volcar filas al KB estático — la búsqueda real ocurre en vivo por turno.
    try {
      await syncNocodbTable({
        baseUrl: body.data.baseUrl,
        tableId: body.data.tableId,
        viewId: body.data.viewId,
        apiToken: body.data.apiToken,
      });
    } catch (err) {
      if (err instanceof NocodbError) return apiError(422, "connect_failed", err.message);
      throw err;
    }
    content = "(tabla grande — el agente la consulta en vivo en cada mensaje, no se precarga aquí)";
  } else {
    try {
      const synced = await syncNocodbTable({
        baseUrl: body.data.baseUrl,
        tableId: body.data.tableId,
        viewId: body.data.viewId,
        apiToken: body.data.apiToken,
      });
      content = synced.content;
    } catch (err) {
      if (err instanceof NocodbError) return apiError(422, "connect_failed", err.message);
      throw err;
    }
  }

  const db = getDb();
  const entryId = newId("kbEntry");
  const tokenEnc = encryptSecret(body.data.apiToken);

  const entry = await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(schema.kbEntry)
      .values({
        id: entryId,
        organizationId: session.organizationId,
        kind: "nocodb",
        content,
        sourceUrl: body.data.baseUrl,
        syncStatus: "ok",
        lastSyncedAt: new Date(),
      })
      .returning();
    await tx.insert(schema.kbNocodbSource).values({
      id: newId("kbNocodbSource"),
      kbEntryId: entryId,
      organizationId: session.organizationId,
      baseUrl: body.data.baseUrl,
      tableId: body.data.tableId,
      viewId: body.data.viewId ?? null,
      apiTokenCipher: tokenEnc.cipher,
      apiTokenIv: tokenEnc.iv,
      apiTokenTag: tokenEnc.tag,
      searchOnly: body.data.searchOnly,
    });
    return inserted[0];
  });
  if (!entry) return apiError(500, "internal", "No se pudo crear");
  // Tabla en vivo: no se trocea (se marca lista sin fragmentos); si se cargó, se trocea para buscarla.
  await reindexEntry(session.organizationId, entryId, body.data.searchOnly ? null : content);
  return Response.json({ entry }, { status: 201 });
});
