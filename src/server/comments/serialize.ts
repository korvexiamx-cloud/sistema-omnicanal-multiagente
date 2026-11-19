import type { schema } from "@/lib/db";
import type { CommentDto } from "@/lib/comments";

type Row = typeof schema.comment.$inferSelect;

export function serializeComment(c: Row): CommentDto {
  return {
    id: c.id,
    channel: c.channel,
    postId: c.postId,
    parentExternalId: c.parentExternalId,
    authorName: c.authorName,
    text: c.text,
    status: c.status,
    replyText: c.replyText,
    repliedAt: c.repliedAt?.toISOString() ?? null,
    commentedAt: c.commentedAt.toISOString(),
    autoDmStatus: c.autoDmStatus,
    autoDmError: c.autoDmError,
    aiReplyError: c.aiReplyError,
    // Facebook acepta el id del comentario como enlace; Instagram no da uno por webhook.
    liked: c.liked,
    permalink: c.channel === "facebook" ? `https://www.facebook.com/${c.externalId}` : null,
  };
}
