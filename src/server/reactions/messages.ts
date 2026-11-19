import { and, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { MetaApiError } from "@/lib/meta/client";
import { canReactOnChannel, HEART, pickMessageReaction, reactionsFor } from "@/lib/reactions";
import { publish } from "@/server/events/bus";
import { FB_PREFIX, IG_PREFIX } from "@/server/inbox/identity";
import { getCommentSettings } from "@/server/comments/settings";
import { getInstagramCredentialsByOrg } from "@/server/instagram/credentials";
import { sendInstagramReaction } from "@/server/instagram/send";
import { getMessengerCredentialsByOrg, markMessengerReconnectRequired } from "@/server/messenger/credentials";
import { sendMessengerReaction } from "@/server/messenger/send";

export type ReactResult = { ok: true; emoji: string | null } | { ok: false; status: number; message: string };

/** El id crudo de Meta: el CRM guarda los de Messenger como `fb_<mid>` y los de Instagram como `ig_<mid>`. */
export function rawMessageId(waMessageId: string): string {
  return waMessageId.replace(/^(?:fb_|ig_)/, "");
}

/** Avisa a la Bandeja (SSE) con el mensaje completo —con su adjunto— para que la reacción aparezca sin recargar. */
async function publishUpdated(organizationId: string, messageId: string): Promise<void> {
  const [row] = await getDb()
    .select({ message: schema.message, media: schema.mediaAsset })
    .from(schema.message)
    .leftJoin(schema.mediaAsset, eq(schema.message.mediaAssetId, schema.mediaAsset.id))
    .where(scoped(schema.message.organizationId, organizationId, eq(schema.message.id, messageId)))
    .limit(1);
  if (!row) return;
  // Import diferido: `inbox/ingest` importa este módulo para la reacción automática (evita el ciclo al cargar).
  const { serializeMessage } = await import("@/server/inbox/ingest");
  publish(organizationId, {
    type: "message.updated",
    data: { conversationId: row.message.conversationId, message: serializeMessage(row.message, row.media) },
  });
}

/**
 * El negocio reacciona (emoji) o quita su reacción (null) a un mensaje del CLIENTE en Messenger o Instagram.
 * Lo usan la bandeja (una persona) y la reacción automática; nunca toca la API en el Laboratorio.
 */
export async function reactToMessage(input: {
  organizationId: string;
  /** Si viene, el mensaje debe ser de esa conversación (la ruta ya validó que la persona la puede ver). */
  conversationId?: string;
  messageId: string;
  emoji: string | null;
}): Promise<ReactResult> {
  const db = getDb();
  const rows = await db
    .select({ message: schema.message, conversation: schema.conversation, waIdentity: schema.contact.waIdentity })
    .from(schema.message)
    .innerJoin(schema.conversation, eq(schema.conversation.id, schema.message.conversationId))
    .innerJoin(schema.contact, eq(schema.contact.id, schema.conversation.contactId))
    .where(scoped(schema.message.organizationId, input.organizationId, eq(schema.message.id, input.messageId)))
    .limit(1);
  const row = rows[0];
  if (!row || (input.conversationId && row.message.conversationId !== input.conversationId)) {
    return { ok: false, status: 404, message: "Mensaje no encontrado" };
  }
  const { message, conversation } = row;

  if (!canReactOnChannel(conversation.channel)) {
    return { ok: false, status: 422, message: "Solo se puede reaccionar en Messenger e Instagram" };
  }
  if (message.direction !== "in" || !message.waMessageId) {
    return { ok: false, status: 422, message: "Solo se puede reaccionar a mensajes del cliente" };
  }
  if (input.emoji && !reactionsFor(conversation.channel).includes(input.emoji)) {
    return { ok: false, status: 422, message: "Esa reacción no está disponible en este canal" };
  }
  if (conversation.isTest) {
    return { ok: false, status: 409, message: "Las conversaciones de prueba no reaccionan en Meta" };
  }

  const mid = rawMessageId(message.waMessageId);
  try {
    if (conversation.channel === "messenger") {
      const creds = await getMessengerCredentialsByOrg(input.organizationId);
      if (!creds || creds.status !== "connected") {
        return { ok: false, status: 409, message: "Conecta tu página de Facebook para reaccionar" };
      }
      const recipient = row.waIdentity.startsWith(FB_PREFIX) ? row.waIdentity.slice(FB_PREFIX.length) : row.waIdentity;
      try {
        await sendMessengerReaction({ credentials: creds, recipient, messageId: mid, emoji: input.emoji });
      } catch (err) {
        if (err instanceof MetaApiError && err.isAuthError) await markMessengerReconnectRequired(input.organizationId);
        throw err;
      }
    } else {
      const creds = await getInstagramCredentialsByOrg(input.organizationId);
      if (!creds || creds.status !== "connected") {
        return { ok: false, status: 409, message: "Conecta tu cuenta de Instagram para reaccionar" };
      }
      const recipient = row.waIdentity.startsWith(IG_PREFIX) ? row.waIdentity.slice(IG_PREFIX.length) : row.waIdentity;
      await sendInstagramReaction({ credentials: creds, recipient, messageId: mid, emoji: input.emoji });
    }
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Meta no aceptó la reacción";
    const unavailable = err instanceof MetaApiError && (err.status === 0 || err.status >= 500);
    return { ok: false, status: unavailable ? 503 : 422, message: detail };
  }

  await db
    .update(schema.message)
    .set({ reactionOut: input.emoji })
    .where(and(eq(schema.message.id, message.id), eq(schema.message.organizationId, input.organizationId)));
  await publishUpdated(input.organizationId, message.id);
  return { ok: true, emoji: input.emoji };
}

/**
 * El CLIENTE reaccionó (o quitó su reacción) a un mensaje: webhook `message_reactions` / `messaging_reactions`.
 * Idempotente: repetir el evento deja el mismo estado.
 */
export async function applyCustomerReaction(input: {
  organizationId: string;
  channel: "messenger" | "instagram";
  mid: string;
  emoji: string | null;
}): Promise<void> {
  const prefix = input.channel === "messenger" ? "fb_" : "ig_";
  const rows = await getDb()
    .update(schema.message)
    .set({ reactionIn: input.emoji })
    .where(
      and(
        eq(schema.message.organizationId, input.organizationId),
        inArray(schema.message.waMessageId, [input.mid, `${prefix}${input.mid}`])
      )
    )
    .returning({ id: schema.message.id });
  for (const r of rows) await publishUpdated(input.organizationId, r.id);
}

/**
 * Reacción automática a un mensaje ENTRANTE, según el modo del negocio. Best-effort: nunca lanza ni frena la
 * ingesta. Si una persona está atendiendo (IA pausada o handoff) no se mete.
 */
export async function maybeAutoReact(input: {
  organizationId: string;
  messageId: string;
  channel: string;
  text: string | null;
  aiPaused: boolean;
  isTest: boolean;
}): Promise<void> {
  try {
    if (!canReactOnChannel(input.channel) || input.aiPaused || input.isTest) return;
    const settings = await getCommentSettings(input.organizationId);
    const mode = settings?.reactionMessageMode ?? "off";
    if (mode === "off") return;
    let emoji = pickMessageReaction(input.text, mode);
    if (!emoji) return;
    if (!reactionsFor(input.channel).includes(emoji)) emoji = HEART;
    const res = await reactToMessage({ organizationId: input.organizationId, messageId: input.messageId, emoji });
    if (!res.ok) console.warn(`[reacciones] no se pudo reaccionar (${input.messageId}): ${res.message}`);
  } catch (err) {
    console.warn(
      `[reacciones] reacción automática falló (${input.messageId}):`,
      err instanceof Error ? err.message : err
    );
  }
}
