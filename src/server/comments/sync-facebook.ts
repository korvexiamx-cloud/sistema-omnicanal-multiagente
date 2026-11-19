import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { graphRequest, MetaApiError } from "@/lib/meta/client";
import { isChannelEnabledForOrg } from "@/server/channels/enabled";
import { publish } from "@/server/events/bus";
import { getMessengerCredentialsByOrg, markMessengerReconnectRequired } from "@/server/messenger/credentials";
import type { IncomingComment } from "@/server/comments/parse";

/**
 * Sincroniza por lectura los comentarios de la página de Facebook: pregunta a
 * la API (`GET /{page-id}/feed` con `comments` anidados, permisos
 * `pages_read_engagement`/`pages_manage_engagement`) en vez de esperar al
 * webhook. Respaldo cuando el webhook no entrega eventos — mismo patrón que
 * `sync-instagram.ts`.
 *
 * Idempotente: el índice único (organización, canal, id externo) evita
 * duplicados. NO manda el mensaje privado automático: al leer historial podría
 * escribirle a gente que comentó hace días.
 */

const POSTS_LIMIT = 10;
const COMMENTS_LIMIT = 50;

type ApiComment = {
  id?: unknown;
  message?: unknown;
  created_time?: unknown;
  from?: { id?: unknown; name?: unknown } | null;
  parent?: { id?: unknown } | null;
  comments?: { data?: unknown } | null;
};

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

function toDate(v: unknown): Date {
  const s = str(v);
  if (s) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date();
}

/**
 * Convierte la respuesta de `/{post}/comments` (con hijos anidados) en
 * comentarios listos para guardar. Pura (sin red ni BD). Descarta los del
 * propio negocio: no son preguntas pendientes.
 */
function parseFacebookApiComments(input: {
  postId: string;
  pageId: string;
  data: unknown;
}): IncomingComment[] {
  const out: IncomingComment[] = [];

  const visit = (raw: unknown, parentExternalId: string | null) => {
    if (!raw || typeof raw !== "object") return;
    const c = raw as ApiComment;
    const externalId = str(c.id);
    const text = str(c.message);
    if (!externalId || !text) return;
    const authorId = str(c.from?.id);
    const isOwn = authorId === input.pageId;
    if (!isOwn) {
      out.push({
        channel: "facebook",
        routeKey: input.pageId,
        externalId,
        postId: input.postId,
        parentExternalId: parentExternalId ?? str(c.parent?.id),
        authorId,
        authorName: str(c.from?.name),
        text,
        commentedAt: toDate(c.created_time),
      });
    }
    const nested = c.comments?.data;
    if (Array.isArray(nested)) for (const r of nested) visit(r, externalId);
  };

  const list = (input.data as { data?: unknown } | null)?.data;
  if (Array.isArray(list)) for (const c of list) visit(c, null);
  return out;
}

/**
 * Facebook sí distingue el autor en las respuestas anidadas (a diferencia de
 * Instagram), así que ahí basta con comparar `from.id` contra la página. Este
 * eco por texto solo hace falta si alguna vez el `from` viene incompleto.
 */
function isOwnReplyEcho(
  evt: Pick<IncomingComment, "parentExternalId" | "text">,
  sentReplies: ReadonlyMap<string, string>
): boolean {
  if (!evt.parentExternalId) return false;
  const sent = sentReplies.get(evt.parentExternalId);
  return sent !== undefined && sent.trim() === evt.text.trim();
}

type SyncResult =
  | { ok: true; scanned: number; imported: number }
  | { ok: false; status: number; message: string };

export async function syncFacebookComments(organizationId: string): Promise<SyncResult> {
  if (!(await isChannelEnabledForOrg(organizationId, "messenger"))) {
    return { ok: false, status: 409, message: "El canal de Facebook no está activo" };
  }
  const creds = await getMessengerCredentialsByOrg(organizationId);
  if (!creds || creds.source !== "meta" || !creds.pageId) {
    return { ok: false, status: 409, message: "Conecta tu página de Facebook para sincronizar comentarios" };
  }
  if (creds.status === "reconnect_required") {
    return { ok: false, status: 409, message: "Reconecta tu página de Facebook" };
  }

  const fail = async (err: MetaApiError): Promise<SyncResult> => {
    if (err.isAuthError) await markMessengerReconnectRequired(organizationId);
    return { ok: false, status: err.status || 422, message: err.message };
  };

  const replyFields = "id,message,created_time,from,parent";
  const fields = `id,comments.limit(${COMMENTS_LIMIT}){${replyFields},comments.limit(${COMMENTS_LIMIT}){${replyFields}}}`;
  const db = getDb();
  let scanned = 0;
  let imported = 0;

  const sentRows = await db
    .select({ externalId: schema.comment.externalId, replyText: schema.comment.replyText })
    .from(schema.comment)
    .where(
      and(
        eq(schema.comment.organizationId, organizationId),
        eq(schema.comment.channel, "facebook"),
        isNotNull(schema.comment.replyText)
      )
    );
  const sentReplies = new Map<string, string>();
  for (const r of sentRows) if (r.replyText) sentReplies.set(r.externalId, r.replyText);

  let posts: Array<{ id?: unknown; comments?: { data?: unknown } | null }>;
  try {
    const page = await graphRequest<{ data?: typeof posts }>(
      `${creds.pageId}/feed?fields=${encodeURIComponent(fields)}&limit=${POSTS_LIMIT}`,
      { token: creds.token }
    );
    posts = page.data ?? [];
  } catch (err) {
    if (err instanceof MetaApiError) return fail(err);
    return { ok: false, status: 503, message: "No se pudo contactar a Facebook" };
  }

  for (const post of posts) {
    const postId = str(post.id);
    if (!postId) continue;
    const comments = parseFacebookApiComments({ postId, pageId: creds.pageId, data: post.comments });
    scanned += comments.length;
    for (const evt of comments) {
      if (isOwnReplyEcho(evt, sentReplies)) {
        await db
          .update(schema.comment)
          .set({ status: "done" })
          .where(
            and(
              eq(schema.comment.organizationId, organizationId),
              eq(schema.comment.channel, "facebook"),
              eq(schema.comment.externalId, evt.externalId),
              eq(schema.comment.status, "new")
            )
          );
        continue;
      }
      const inserted = await db
        .insert(schema.comment)
        .values({
          id: newId("comment"),
          organizationId,
          channel: "facebook",
          externalId: evt.externalId,
          postId: evt.postId,
          parentExternalId: evt.parentExternalId,
          authorId: evt.authorId,
          authorName: evt.authorName,
          text: evt.text,
          commentedAt: evt.commentedAt,
        })
        .onConflictDoNothing()
        .returning();
      const row = inserted[0];
      if (row) {
        imported += 1;
        publish(organizationId, { type: "comment.new", data: { commentId: row.id } });
      } else if (evt.authorName) {
        await db
          .update(schema.comment)
          .set({ authorName: evt.authorName, authorId: evt.authorId })
          .where(
            and(
              eq(schema.comment.organizationId, organizationId),
              eq(schema.comment.channel, "facebook"),
              eq(schema.comment.externalId, evt.externalId),
              isNull(schema.comment.authorName)
            )
          );
      }
    }
  }
  return { ok: true, scanned, imported };
}
