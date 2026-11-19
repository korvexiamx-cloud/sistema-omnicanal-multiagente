import type { CommentChannel } from "@/lib/comments";

/**
 * Lee los comentarios que trae un webhook de Meta. Puro (sin BD) para poder
 * probarlo con payloads de ejemplo.
 *
 * - Facebook: `object: "page"`, `entry[].changes[]` con `field: "feed"` y
 *   `value.item: "comment"`.
 * - Instagram: `object: "instagram"`, `entry[].changes[]` con `field: "comments"`.
 */

export type IncomingComment = {
  channel: CommentChannel;
  /** `entry.id`: la página (Facebook) o el perfil (Instagram) dueño de la publicación. */
  routeKey: string;
  externalId: string;
  postId: string | null;
  parentExternalId: string | null;
  authorId: string | null;
  authorName: string | null;
  text: string;
  commentedAt: Date;
};

type Change = { field?: string; value?: Record<string, unknown> };
type Payload = { object?: string; entry?: Array<{ id?: string; time?: number; changes?: Change[] }> };

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

function toDate(seconds: unknown, fallbackMs?: number): Date {
  const n = typeof seconds === "number" ? seconds : Number(seconds);
  if (Number.isFinite(n) && n > 0) return new Date(n * 1000);
  return new Date(fallbackMs ?? Date.now());
}

export function parseMetaComments(payload: unknown): IncomingComment[] {
  const body = payload as Payload;
  if (!body || typeof body !== "object") return [];
  const out: IncomingComment[] = [];

  for (const entry of body.entry ?? []) {
    const routeKey = str(entry.id);
    if (!routeKey) continue;
    const entryMs = typeof entry.time === "number" ? entry.time * 1000 : undefined;

    for (const change of entry.changes ?? []) {
      const v = change.value;
      if (!v) continue;

      if (body.object === "page" && change.field === "feed") {
        // Solo comentarios NUEVOS: editar o borrar no crea uno.
        if (v.item !== "comment" || v.verb !== "add") continue;
        const externalId = str(v.comment_id);
        const text = str(v.message);
        if (!externalId || !text) continue;
        const from = (v.from ?? {}) as { id?: unknown; name?: unknown };
        // En Facebook `parent_id` es la publicación cuando el comentario es de primer nivel.
        const parent = str(v.parent_id);
        const postId = str(v.post_id);
        out.push({
          channel: "facebook",
          routeKey,
          externalId,
          postId,
          parentExternalId: parent && parent !== postId ? parent : null,
          authorId: str(from.id),
          authorName: str(from.name),
          text,
          commentedAt: toDate(v.created_time, entryMs),
        });
      } else if (body.object === "instagram" && change.field === "comments") {
        const externalId = str(v.id);
        const text = str(v.text);
        if (!externalId || !text) continue;
        const from = (v.from ?? {}) as { id?: unknown; username?: unknown };
        const media = (v.media ?? {}) as { id?: unknown };
        out.push({
          channel: "instagram",
          routeKey,
          externalId,
          postId: str(media.id),
          parentExternalId: str(v.parent_id),
          authorId: str(from.id),
          authorName: str(from.username),
          text,
          commentedAt: new Date(entryMs ?? Date.now()),
        });
      }
    }
  }
  return out;
}
