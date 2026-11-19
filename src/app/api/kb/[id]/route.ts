import { rm } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { attachmentsSchema } from "@/lib/message-attachments";
import { deleteKbFile } from "@/server/kb/storage";
import { mediaFilePath } from "@/server/whatsapp/media";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  question: z.string().trim().min(1).max(500).optional(),
  answer: z.string().trim().min(1).max(4000).optional(),
  content: z.string().trim().min(1).max(8000).optional(),
  /** Enlace de una entrada "qa"; cadena vacía o null lo quita. */
  linkUrl: z
    .union([
      z.literal("").transform(() => null),
      z.null(),
      z
        .string()
        .trim()
        .max(2000)
        .url()
        .refine((u) => /^https?:\/\//i.test(u), "Solo enlaces http(s)"),
    ])
    .optional(),
  /** Adjuntos extra (producto, perfil, lugar, enlace, archivo); lista vacía los quita. */
  attachments: attachmentsSchema.optional(),
});

export const PATCH = withCapability("agent_catalog", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  const db = getDb();
  const updated = await db
    .update(schema.kbEntry)
    .set({ ...body.data, updatedAt: new Date() })
    .where(
      scoped(
        schema.kbEntry.organizationId,
        session.organizationId,
        eq(schema.kbEntry.id, id)
      )
    )
    .returning();
  if (!updated[0]) return apiError(404, "not_found", "Entrada no encontrada");
  return Response.json({ entry: updated[0] });
});

export const DELETE = withCapability("agent_catalog", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const db = getDb();
  const deleted = await db
    .delete(schema.kbEntry)
    .where(
      scoped(
        schema.kbEntry.organizationId,
        session.organizationId,
        eq(schema.kbEntry.id, id)
      )
    )
    .returning();
  if (!deleted[0]) return apiError(404, "not_found", "Entrada no encontrada");
  if (deleted[0].kind === "pdf") {
    await deleteKbFile(session.organizationId, deleted[0].id);
  }
  if (deleted[0].docName) {
    await rm(mediaFilePath(session.organizationId, `kb-${deleted[0].id}-doc`), {
      force: true,
    }).catch(() => null);
  }
  return Response.json({ deleted: true });
});
