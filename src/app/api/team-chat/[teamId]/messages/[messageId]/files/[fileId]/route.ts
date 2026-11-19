import { and, eq } from "drizzle-orm";
import { apiError, withPage } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { readAttachment } from "@/server/team-chat/files";
import { isTeamMember } from "@/server/team-chat/service";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ teamId: string; messageId: string; fileId: string }> };

/** Sirve un archivo del chat: solo a miembros de ESE equipo. Los documentos siempre salen como descarga. */
export const GET = withPage("team-chat", async (session, _req: Request, ctx: Ctx) => {
  const { teamId, messageId, fileId } = await ctx.params;
  if (!(await isTeamMember(session.organizationId, session.userId, teamId))) {
    return apiError(404, "not_found", "Archivo no encontrado");
  }
  const row = (
    await getDb()
      .select({ attachments: schema.teamMessage.attachments })
      .from(schema.teamMessage)
      .where(
        and(
          eq(schema.teamMessage.id, messageId),
          eq(schema.teamMessage.teamId, teamId),
          eq(schema.teamMessage.organizationId, session.organizationId)
        )
      )
      .limit(1)
  )[0];
  const meta = row?.attachments.find((a) => a.id === fileId);
  const bytes = meta ? await readAttachment(session.organizationId, messageId, fileId) : null;
  if (!meta || !bytes) return apiError(404, "not_found", "Archivo no encontrado");
  const headers: Record<string, string> = {
    "content-type": meta.mime,
    "x-content-type-options": "nosniff",
    "cache-control": "private, max-age=300",
    "content-security-policy": "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'",
  };
  if (meta.kind === "file") headers["content-disposition"] = `attachment; filename*=UTF-8''${encodeURIComponent(meta.name)}`;
  return new Response(new Uint8Array(bytes), { headers });
});
