import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const putSchema = z.object({ userIds: z.array(z.string().min(1)).max(200) });

/** Reemplaza los miembros del equipo (solo usuarios de esta organización). */
export const PUT = withCapability("team", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  const db = getDb();

  const t = await db
    .select({ id: schema.team.id })
    .from(schema.team)
    .where(scoped(schema.team.organizationId, session.organizationId, eq(schema.team.id, id), eq(schema.team.kind, "group")))
    .limit(1);
  if (!t[0]) return apiError(404, "not_found", "Equipo no encontrado");

  const valid = body.data.userIds.length
    ? await db
        .select({ userId: schema.member.userId })
        .from(schema.member)
        .where(
          and(
            eq(schema.member.organizationId, session.organizationId),
            inArray(schema.member.userId, body.data.userIds)
          )
        )
    : [];
  await db.delete(schema.teamMember).where(eq(schema.teamMember.teamId, id));
  if (valid.length) {
    await db
      .insert(schema.teamMember)
      .values(valid.map((v) => ({ teamId: id, userId: v.userId })))
      .onConflictDoNothing();
  }
  return Response.json({ ok: true });
});

export const DELETE = withCapability("team", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const deleted = await getDb()
    .delete(schema.team)
    .where(scoped(schema.team.organizationId, session.organizationId, eq(schema.team.id, id), eq(schema.team.kind, "group")))
    .returning({ id: schema.team.id });
  if (!deleted[0]) return apiError(404, "not_found", "Equipo no encontrado");
  return Response.json({ deleted: true });
});
