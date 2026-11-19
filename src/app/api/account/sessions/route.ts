import { and, desc, eq, gte } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";

export const dynamic = "force-dynamic";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Accesos de la propia cuenta: sesiones abiertas ahora y las iniciadas en los últimos 7 días. Es por usuario (nadie
 * ve las de otra persona) y nunca devuelve el token de la sesión.
 */
export const GET = withAuth(async (session) => {
  const db = getDb();
  const since = new Date(Date.now() - WEEK_MS);
  const rows = await db
    .select({
      id: schema.session.id,
      createdAt: schema.session.createdAt,
      updatedAt: schema.session.updatedAt,
      expiresAt: schema.session.expiresAt,
      ipAddress: schema.session.ipAddress,
      userAgent: schema.session.userAgent,
    })
    .from(schema.session)
    .where(and(eq(schema.session.userId, session.userId), gte(schema.session.createdAt, since)))
    .orderBy(desc(schema.session.createdAt))
    .limit(100);

  const now = Date.now();
  return Response.json({
    sessions: rows.map((r) => ({
      id: r.id,
      createdAt: r.createdAt.toISOString(),
      lastSeenAt: r.updatedAt.toISOString(),
      ipAddress: r.ipAddress,
      userAgent: r.userAgent,
      active: r.expiresAt.getTime() > now,
    })),
  });
});
