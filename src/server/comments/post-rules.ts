import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { isEmptyRule, normalizeRule, type PostRule } from "@/lib/comment-post-rule";
import type { CommentChannel } from "@/lib/comments";

type RuleRow = typeof schema.commentPostRule.$inferSelect;

const toRule = (r: RuleRow): PostRule => ({
  publicReplyMode: r.publicReplyMode,
  publicReplyText: r.publicReplyText,
  aiReplyPrompt: r.aiReplyPrompt,
  autoDmMode: r.autoDmMode,
  autoDmText: r.autoDmText,
  keywords: r.keywords,
});

const ruleWhere = (organizationId: string, channel: CommentChannel, postId: string) =>
  and(
    eq(schema.commentPostRule.organizationId, organizationId),
    eq(schema.commentPostRule.channel, channel),
    eq(schema.commentPostRule.postId, postId)
  );

/** La regla de una publicación, o null si no tiene (= se usa lo general). */
export async function getPostRule(
  organizationId: string,
  channel: CommentChannel,
  postId: string | null
): Promise<PostRule | null> {
  if (!postId) return null;
  const rows = await getDb()
    .select()
    .from(schema.commentPostRule)
    .where(ruleWhere(organizationId, channel, postId))
    .limit(1);
  return rows[0] ? toRule(rows[0]) : null;
}

export async function deletePostRule(organizationId: string, channel: CommentChannel, postId: string): Promise<void> {
  await getDb().delete(schema.commentPostRule).where(ruleWhere(organizationId, channel, postId));
}

/** Guarda la regla; si no cambia nada respecto a lo general, la borra. */
export async function savePostRule(
  organizationId: string,
  channel: CommentChannel,
  postId: string,
  input: Partial<PostRule>
): Promise<PostRule | null> {
  const rule = normalizeRule(input);
  if (isEmptyRule(rule)) {
    await deletePostRule(organizationId, channel, postId);
    return null;
  }
  await getDb()
    .insert(schema.commentPostRule)
    .values({ id: newId("commentPostRule"), organizationId, channel, postId, ...rule })
    .onConflictDoUpdate({
      target: [schema.commentPostRule.organizationId, schema.commentPostRule.channel, schema.commentPostRule.postId],
      set: { ...rule, updatedAt: new Date() },
    });
  return rule;
}

export type PostWithRule = {
  channel: CommentChannel;
  postId: string;
  rule: PostRule | null;
};

/**
 * Las publicaciones que se pueden configurar: las que se subieron desde el CRM (Publicaciones), las que ya tienen
 * comentarios y las que ya tienen una regla. Más recientes primero, máximo 40.
 */
export async function listPostsWithRules(organizationId: string): Promise<PostWithRule[]> {
  const db = getDb();
  const [published, commented, rules] = await Promise.all([
    db
      .select({
        destination: schema.publicationTarget.destination,
        postId: schema.publicationTarget.platformPostId,
      })
      .from(schema.publicationTarget)
      .innerJoin(schema.publication, eq(schema.publication.id, schema.publicationTarget.publicationId))
      .where(
        and(
          eq(schema.publication.organizationId, organizationId),
          eq(schema.publicationTarget.status, "published"),
          isNotNull(schema.publicationTarget.platformPostId),
          inArray(schema.publicationTarget.destination, ["facebook_feed", "instagram_feed"])
        )
      )
      .orderBy(desc(schema.publicationTarget.publishedAt))
      .limit(40),
    db
      .selectDistinctOn([schema.comment.channel, schema.comment.postId], {
        channel: schema.comment.channel,
        postId: schema.comment.postId,
        at: schema.comment.commentedAt,
      })
      .from(schema.comment)
      .where(and(eq(schema.comment.organizationId, organizationId), isNotNull(schema.comment.postId)))
      .orderBy(schema.comment.channel, schema.comment.postId, desc(schema.comment.commentedAt))
      .limit(100),
    db.select().from(schema.commentPostRule).where(eq(schema.commentPostRule.organizationId, organizationId)),
  ]);

  const byKey = new Map<string, PostWithRule & { at: number }>();
  const key = (c: string, p: string) => `${c}:${p}`;
  published.forEach((p, i) => {
    if (!p.postId) return;
    const channel: CommentChannel = p.destination === "facebook_feed" ? "facebook" : "instagram";
    byKey.set(key(channel, p.postId), { channel, postId: p.postId, rule: null, at: 1e15 - i });
  });
  for (const c of commented) {
    if (!c.postId) continue;
    const k = key(c.channel, c.postId);
    if (!byKey.has(k)) byKey.set(k, { channel: c.channel, postId: c.postId, rule: null, at: c.at.getTime() });
  }
  for (const r of rules) {
    const k = key(r.channel, r.postId);
    const hit = byKey.get(k) ?? { channel: r.channel, postId: r.postId, rule: null, at: r.updatedAt.getTime() };
    hit.rule = toRule(r);
    byKey.set(k, hit);
  }
  return [...byKey.values()]
    .sort((a, b) => b.at - a.at)
    .slice(0, 40)
    .map(({ channel, postId, rule }) => ({ channel, postId, rule }));
}
