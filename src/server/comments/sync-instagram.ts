import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { isChannelEnabledForOrg } from "@/server/channels/enabled";
import { publish } from "@/server/events/bus";
import { getInstagramCredentialsByOrg, markInstagramReconnectRequired } from "@/server/instagram/credentials";
import { IG_GRAPH_BASE, IG_GRAPH_VERSION } from "@/server/instagram/send";
import type { IncomingComment } from "@/server/comments/parse";

/**
 * Sincroniza por lectura los comentarios de Instagram: pregunta a la API
 * (`GET /{ig-user}/media` y `GET /{media}/comments`, permiso
 * `instagram_business_manage_comments`) en vez de esperar al webhook. Sirve de
 * respaldo cuando el webhook no entrega eventos.
 *
 * Idempotente: el índice único (organización, canal, id externo) evita
 * duplicados. NO manda el mensaje privado automático: al leer historial podría
 * escribirle a gente que comentó hace días.
 */

/** Publicaciones recientes que se revisan y comentarios por publicación (una página de cada una). */
const MEDIA_LIMIT = 10;
const COMMENTS_LIMIT = 50;

type ApiComment = {
  id?: unknown;
  text?: unknown;
  timestamp?: unknown;
  username?: unknown;
  from?: { id?: unknown; username?: unknown } | null;
  parent_id?: unknown;
  replies?: { data?: unknown } | null;
};

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

/** Instagram manda `+0000` sin dos puntos; se normaliza para que `Date` lo entienda en cualquier motor. */
function toDate(v: unknown): Date {
  const s = str(v);
  if (s) {
    const d = new Date(s.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date();
}

/**
 * Convierte la respuesta de `/{media}/comments` (con `replies` anidadas) en
 * comentarios listos para guardar. Puro (sin red ni BD). Descarta los del propio
 * negocio: no son preguntas pendientes.
 */
export function parseInstagramApiComments(input: {
  mediaId: string;
  igUserId: string;
  ownUsername: string | null;
  data: unknown;
}): IncomingComment[] {
  const own = input.ownUsername?.toLowerCase() ?? null;
  const out: IncomingComment[] = [];

  const visit = (raw: unknown, parentExternalId: string | null) => {
    if (!raw || typeof raw !== "object") return;
    const c = raw as ApiComment;
    const externalId = str(c.id);
    const text = str(c.text);
    if (!externalId || !text) return;
    const username = str(c.username) ?? str(c.from?.username);
    const authorId = str(c.from?.id);
    const isOwn = authorId === input.igUserId || (own !== null && username?.toLowerCase() === own);
    if (!isOwn) {
      out.push({
        channel: "instagram",
        routeKey: input.igUserId,
        externalId,
        postId: input.mediaId,
        parentExternalId: parentExternalId ?? str(c.parent_id),
        authorId,
        authorName: username,
        text,
        commentedAt: toDate(c.timestamp),
      });
    }
    const replies = c.replies?.data;
    if (Array.isArray(replies)) for (const r of replies) visit(r, externalId);
  };

  const list = (input.data as { data?: unknown } | null)?.data;
  if (Array.isArray(list)) for (const c of list) visit(c, null);
  return out;
}

/**
 * Instagram no devuelve el autor de las respuestas anidadas, así que las que
 * publicó el propio negocio (desde el CRM o el agente) no se distinguen por
 * usuario. Se reconocen por texto: si una respuesta en un hilo dice lo mismo que
 * la respuesta que el CRM ya guardó en el comentario padre, es un eco propio.
 * `sentReplies`: id del comentario → texto con el que se respondió.
 */
export function isOwnReplyEcho(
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

async function igGet(path: string, token: string): Promise<{ ok: true; json: unknown } | { ok: false; status: number; message: string; authError: boolean }> {
  let res: Response;
  try {
    res = await fetch(`${IG_GRAPH_BASE}/${IG_GRAPH_VERSION}/${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    return { ok: false, status: 503, message: "No se pudo contactar a Instagram", authError: false };
  }
  const json = (await res.json().catch(() => null)) as { error?: { message?: string; code?: number } } | null;
  if (!res.ok) {
    return {
      ok: false,
      status: 422,
      message: json?.error?.message ?? "Instagram rechazó la lectura de comentarios",
      authError: res.status === 401 || json?.error?.code === 190,
    };
  }
  return { ok: true, json };
}

export async function syncInstagramComments(organizationId: string): Promise<SyncResult> {
  if (!(await isChannelEnabledForOrg(organizationId, "instagram"))) {
    return { ok: false, status: 409, message: "El canal de Instagram no está activo" };
  }
  const creds = await getInstagramCredentialsByOrg(organizationId);
  if (!creds || creds.source !== "meta") {
    return { ok: false, status: 409, message: "Conecta tu cuenta de Instagram para sincronizar comentarios" };
  }
  if (creds.status === "reconnect_required") {
    return { ok: false, status: 409, message: "Reconecta tu cuenta de Instagram" };
  }

  const fail = async (r: { status: number; message: string; authError: boolean }): Promise<SyncResult> => {
    if (r.authError) await markInstagramReconnectRequired(organizationId);
    return { ok: false, status: r.status, message: r.message };
  };

  // `me` en vez del id guardado: Meta maneja dos ids por perfil (el del webhook y el de `/me`);
  // el token ya identifica la cuenta y así la lectura no depende de cuál se guardó.
  const media = await igGet(`me/media?fields=id&limit=${MEDIA_LIMIT}`, creds.token);
  if (!media.ok) return fail(media);
  const mediaIds = ((media.json as { data?: Array<{ id?: unknown }> } | null)?.data ?? [])
    .map((m) => str(m.id))
    .filter((id): id is string => id !== null);

  // `from` sin subcampos solo trae el id: el usuario hay que pedirlo dentro de `from{...}`.
  const replyFields = "id,text,timestamp,username,from{id,username},parent_id";
  const fields = `${replyFields},replies{${replyFields}}`;
  const db = getDb();
  let scanned = 0;
  let imported = 0;

  // Respuestas que el negocio ya publicó: sirven para no reimportarlas como comentarios de clientes.
  const sentRows = await db
    .select({ externalId: schema.comment.externalId, replyText: schema.comment.replyText })
    .from(schema.comment)
    .where(
      and(
        eq(schema.comment.organizationId, organizationId),
        eq(schema.comment.channel, "instagram"),
        isNotNull(schema.comment.replyText)
      )
    );
  const sentReplies = new Map<string, string>();
  for (const r of sentRows) if (r.replyText) sentReplies.set(r.externalId, r.replyText);

  for (const mediaId of mediaIds) {
    const page = await igGet(`${mediaId}/comments?fields=${encodeURIComponent(fields)}&limit=${COMMENTS_LIMIT}`, creds.token);
    if (!page.ok) return fail(page);
    const comments = parseInstagramApiComments({
      mediaId,
      igUserId: creds.igUserId,
      ownUsername: creds.username,
      data: page.json,
    });
    scanned += comments.length;
    for (const evt of comments) {
      if (isOwnReplyEcho(evt, sentReplies)) {
        // Lo escribió el negocio: no es una pregunta pendiente. Si una sincronización anterior
        // ya lo guardó como nuevo, se cierra.
        await db
          .update(schema.comment)
          .set({ status: "done" })
          .where(
            and(
              eq(schema.comment.organizationId, organizationId),
              eq(schema.comment.channel, "instagram"),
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
          channel: "instagram",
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
        // Ya existía (p. ej. importado antes sin autor): solo se completa el autor si falta.
        await db
          .update(schema.comment)
          .set({ authorName: evt.authorName, authorId: evt.authorId })
          .where(
            and(
              eq(schema.comment.organizationId, organizationId),
              eq(schema.comment.channel, "instagram"),
              eq(schema.comment.externalId, evt.externalId),
              isNull(schema.comment.authorName)
            )
          );
      }
    }
  }
  return { ok: true, scanned, imported };
}
