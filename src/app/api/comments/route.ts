import { and, count, desc, eq, type SQL } from "drizzle-orm";
import { withPage } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { CommentChannel, CommentStatus } from "@/lib/comments";
import { serializeComment } from "@/server/comments/serialize";
import { commentsAvailable, commentsDisabledResponse } from "@/server/comments/access";

export const dynamic = "force-dynamic";

const STATUSES = ["new", "replied", "done"] as const;

/** Lista de comentarios de Facebook e Instagram, con los conteos por estado. */
export const GET = withPage("comments", async (session, req: Request) => {
  if (!(await commentsAvailable(session.organizationId))) return commentsDisabledResponse();
  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const channel = url.searchParams.get("channel");
  // Por estado: cada pestaña (Nuevos, Respondidos, Atendidos) trae sus más recientes.
  const limit = Math.min(Number(url.searchParams.get("limit")) || 25, 200);

  const conds: SQL[] = [];
  if (status && (STATUSES as readonly string[]).includes(status)) {
    conds.push(eq(schema.comment.status, status as CommentStatus));
  }
  if (channel === "facebook" || channel === "instagram") {
    conds.push(eq(schema.comment.channel, channel as CommentChannel));
  }

  const db = getDb();
  const fetchRows = (extra: SQL[]) =>
    db
      .select()
      .from(schema.comment)
      .where(scoped(schema.comment.organizationId, session.organizationId, ...(extra.length ? [and(...extra)] : [])))
      .orderBy(desc(schema.comment.commentedAt))
      .limit(limit);
  const rows = (
    status && (STATUSES as readonly string[]).includes(status)
      ? await fetchRows(conds)
      : (
          await Promise.all(
            STATUSES.map((st) => fetchRows([...conds, eq(schema.comment.status, st)]))
          )
        )
          .flat()
          .sort((a, b) => b.commentedAt.getTime() - a.commentedAt.getTime())
  );

  const grouped = await db
    .select({ status: schema.comment.status, n: count() })
    .from(schema.comment)
    .where(scoped(schema.comment.organizationId, session.organizationId))
    .groupBy(schema.comment.status);
  const counts = { new: 0, replied: 0, done: 0 };
  for (const g of grouped) counts[g.status] = Number(g.n);

  return Response.json({ comments: rows.map(serializeComment), counts });
});
