import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";

export const dynamic = "force-dynamic";

/** Equipos/áreas (Ventas, Mantenimiento…) con los userIds de sus miembros. */
export const GET = withAuth(async (session) => {
  const db = getDb();
  const teams = await db
    .select()
    .from(schema.team)
    .where(scoped(schema.team.organizationId, session.organizationId, eq(schema.team.kind, "group")))
    .orderBy(schema.team.createdAt);
  const links = teams.length
    ? await db
        .select()
        .from(schema.teamMember)
        .innerJoin(schema.team, eq(schema.team.id, schema.teamMember.teamId))
        .where(and(eq(schema.team.organizationId, session.organizationId), eq(schema.team.kind, "group")))
    : [];
  return Response.json({
    teams: teams.map((t) => ({
      id: t.id,
      name: t.name,
      photoUrl: t.photoUrl,
      userIds: links.filter((l) => l.team_member.teamId === t.id).map((l) => l.team_member.userId),
    })),
  });
});

const createSchema = z.object({ name: z.string().trim().min(1).max(60) });

export const POST = withCapability("team", async (session, req: Request) => {
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  const db = getDb();
  const inserted = await db
    .insert(schema.team)
    .values({ id: newId("team"), organizationId: session.organizationId, name: body.data.name })
    .onConflictDoNothing()
    .returning();
  if (!inserted[0]) return apiError(409, "duplicate", "Ya existe un equipo con ese nombre");
  return Response.json({ team: { id: inserted[0].id, name: inserted[0].name, photoUrl: null, userIds: [] } }, { status: 201 });
});
