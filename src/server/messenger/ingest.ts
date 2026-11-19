import { needsProfile } from "@/server/inbox/profile-retry";
import { and, eq, inArray, sql } from "drizzle-orm";
import { processMetaComments } from "@/server/comments/ingest";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { publish } from "@/server/events/bus";
import { applyCustomerReaction } from "@/server/reactions/messages";
import { reactionEmoji } from "@/lib/reactions";
import { isChannelEnabledForOrg } from "@/server/channels/enabled";
import { FB_PREFIX, getOrCreateContactByIdentity } from "@/server/inbox/identity";
import {
  getOrCreateConversation,
  ingestInboundMessage,
  serializeMessage,
} from "@/server/inbox/ingest";
import { downloadAttachmentUrl } from "@/server/inbox/remote-media";
import { getMessengerCredentialsByPageId } from "@/server/messenger/credentials";
import { fetchMessengerProfile } from "@/server/messenger/send";
import { downloadProfileImage } from "@/server/inbox/profile-photo";

/**
 * 017 — Adaptadores de entrada del canal de Messenger.
 *
 * Meta manda los mensajes de la página con `object: "page"` y la forma
 * `entry[].messaging[]`. Se normaliza aquí y de ahí en adelante corre el
 * núcleo de ingesta que resuelve contacto, conversación, idempotencia y bus
 * de eventos (SSE).
 *
 * Los normalizadores son funciones puras para poder probarlos sin base de
 * datos: qué se ingiere y qué se descarta (echos, acuses, postbacks, otra
 * plataforma) es la parte que más fácil se rompe cuando el proveedor cambia un
 * campo.
 */

/** Un mensaje entrante ya en la forma que entiende el núcleo. */
type MessengerInbound = {
  /** Llave de enrutado: el ID de la página de Facebook. */
  routeKey: string;
  /** Page-Scoped ID del remitente: la identidad del contacto (`fb:<PSID>`). */
  psid: string;
  /** Id del mensaje en la plataforma, para deduplicar. */
  messageId: string;
  text: string | null;
  /** Tipo para la bandeja: text | image | video | audio | document | sticker | unsupported */
  type: string;
  /** Segundos desde epoch, como lo consume el núcleo. */
  timestamp: string;
  /** Nombre del perfil si el evento lo trae (el webhook de Meta no). */
  profileName: string | null;
  /** Hilo en la plataforma de origen; Meta responde por PSID, así que va null. */
  threadRef: string | null;
  /** URL temporal del adjunto (imagen/video/audio/documento), si trae uno. */
  attachmentUrl: string | null;
};

type MetaPagePayload = {
  object?: string;
  entry?: Array<{
    id?: string;
    time?: number;
    messaging?: Array<{
      sender?: { id?: string };
      recipient?: { id?: string };
      timestamp?: number;
      message?: {
        mid?: string;
        text?: string;
        is_echo?: boolean;
        attachments?: Array<{
          type?: string;
          payload?: { url?: string; sticker_id?: number };
        }>;
      };
      postback?: unknown;
      delivery?: unknown;
      read?: unknown;
      reaction?: { mid?: string; action?: string; emoji?: string; reaction?: string };
    }>;
  }>;
};

/**
 * Tipos de adjunto → tipo de mensaje del CRM. Meta lo entrega como
 * URL temporal (no como id de media persistente): se descarga en cuanto llega
 * (`downloadAttachmentUrl`) antes de que esa URL expire. Si la descarga falla
 * el mensaje se conserva igual con su tipo, solo sin el binario.
 */
const ATTACHMENT_TYPE: Record<string, string> = {
  image: "image",
  video: "video",
  audio: "audio",
  file: "document",
  document: "document",
};

export function normalizeMetaPagePayload(payload: unknown): MessengerInbound[] {
  const body = payload as MetaPagePayload | null;
  if (!body || body.object !== "page") return [];

  const out: MessengerInbound[] = [];
  for (const entry of body.entry ?? []) {
    const pageId = entry.id;
    if (!pageId) continue;

    for (const m of entry.messaging ?? []) {
      const msg = m.message;
      // Acuses de entrega/lectura y postbacks no son mensajes: nada que
      // enseñar en la bandeja.
      if (!msg) continue;
      // Los echos son lo que la página mandó desde su propia bandeja de
      // Facebook. Fuera del alcance de la v1: se ignoran sin ruido.
      if (msg.is_echo) continue;

      const psid = m.sender?.id;
      const mid = msg.mid;
      if (!psid || !mid) continue;

      const text =
        typeof msg.text === "string" && msg.text.length > 0 ? msg.text : null;
      const type = resolveType(text, msg.attachments?.[0]);
      if (!type) continue; // ni texto ni adjunto: no hay nada que ingerir

      out.push({
        routeKey: pageId,
        psid,
        messageId: mid,
        text,
        type,
        timestamp: String(
          m.timestamp ? Math.floor(m.timestamp / 1000) : Math.floor(Date.now() / 1000)
        ),
        // Meta no manda nombre ni usuario en el webhook: se consulta aparte.
        profileName: null,
        threadRef: null,
        attachmentUrl: msg.attachments?.[0]?.payload?.url ?? null,
      });
    }
  }
  return out;
}

/**
 * Echos de la página: lo que el negocio mandó a mano desde Meta Business Suite
 * o la app de Facebook. El remitente es la PÁGINA y el cliente es
 * `recipient.id`. Requiere el campo `message_echoes` en la suscripción de la
 * página (ver `subscribePageWebhook`).
 */
type MessengerEcho = Omit<MessengerInbound, "profileName" | "threadRef">;

export function normalizeMetaPageEchoes(payload: unknown): MessengerEcho[] {
  const body = payload as MetaPagePayload | null;
  if (!body || body.object !== "page") return [];

  const out: MessengerEcho[] = [];
  for (const entry of body.entry ?? []) {
    const pageId = entry.id;
    if (!pageId) continue;
    for (const m of entry.messaging ?? []) {
      const msg = m.message;
      if (!msg?.is_echo) continue;
      const psid = m.recipient?.id;
      const mid = msg.mid;
      if (!psid || !mid) continue;
      const text =
        typeof msg.text === "string" && msg.text.length > 0 ? msg.text : null;
      const type = resolveType(text, msg.attachments?.[0]);
      if (!type) continue;
      out.push({
        routeKey: pageId,
        psid,
        messageId: mid,
        text,
        type,
        timestamp: String(
          m.timestamp ? Math.floor(m.timestamp / 1000) : Math.floor(Date.now() / 1000)
        ),
        attachmentUrl: msg.attachments?.[0]?.payload?.url ?? null,
      });
    }
  }
  return out;
}

/** Reacciones del cliente (campo `message_reactions`): `action` = react | unreact sobre el `mid` de un mensaje. */
export type CustomerReaction = { routeKey: string; mid: string; emoji: string | null };

export function normalizeMetaPageReactions(payload: unknown): CustomerReaction[] {
  const body = payload as MetaPagePayload | null;
  if (!body || body.object !== "page") return [];
  const out: CustomerReaction[] = [];
  for (const entry of body.entry ?? []) {
    if (!entry.id) continue;
    for (const m of entry.messaging ?? []) {
      const r = m.reaction;
      if (!r?.mid) continue;
      out.push({ routeKey: entry.id, mid: r.mid, emoji: reactionEmoji(r) });
    }
  }
  return out;
}

async function ingestReactions(reactions: CustomerReaction[]): Promise<void> {
  for (const r of reactions) {
    const creds = await getMessengerCredentialsByPageId(r.routeKey);
    if (!creds) continue;
    if (!(await isChannelEnabledForOrg(creds.organizationId, "messenger"))) continue;
    await applyCustomerReaction({
      organizationId: creds.organizationId,
      channel: "messenger",
      mid: r.mid,
      emoji: r.emoji,
    });
  }
}

function resolveType(
  text: string | null,
  attachment: { type?: string; payload?: { sticker_id?: number } } | undefined
): string | null {
  if (text) return "text";
  if (!attachment) return null;
  if (attachment.payload?.sticker_id) return "sticker";
  return ATTACHMENT_TYPE[attachment.type ?? ""] ?? "unsupported";
}

export async function processMetaPagePayload(payload: unknown): Promise<void> {
  // Comentarios de la página (campo `feed`): van aparte de los mensajes.
  await processMetaComments(payload).catch((err) =>
    console.error("[comentarios] error procesando comentarios de Facebook:", err)
  );
  await ingestAll(normalizeMetaPagePayload(payload));
  await ingestReactions(normalizeMetaPageReactions(payload)).catch((err) =>
    console.error("[messenger] error procesando reacciones:", err)
  );
  await ingestEchoes(normalizeMetaPageEchoes(payload)).catch((err) =>
    console.error("[messenger] error procesando echos de la página:", err)
  );
}

/**
 * El dueño respondió a mano (Meta Business Suite / app de Facebook): se
 * registra como saliente `manual`, pausa la IA y nunca abre la ventana de
 * 24 h. Idempotente por id de mensaje.
 */
async function ingestEchoes(echoes: MessengerEcho[]): Promise<void> {
  const db = getDb();
  for (const echo of echoes) {
    const creds = await getMessengerCredentialsByPageId(echo.routeKey);
    if (!creds) continue;
    if (!(await isChannelEnabledForOrg(creds.organizationId, "messenger"))) continue;
    const organizationId = creds.organizationId;
    const platformMessageId = `fb_${echo.messageId}`;

    // Meta también devuelve como echo lo que mandó el propio CRM (agente o
    // bandeja): ya está guardado con el id crudo del envío. Sin este cruce se
    // tomaría por una respuesta manual y pausaría la IA tras su primer mensaje.
    const propio = await db
      .select({ id: schema.message.id })
      .from(schema.message)
      .where(
        and(
          eq(schema.message.organizationId, organizationId),
          inArray(schema.message.waMessageId, [echo.messageId, platformMessageId])
        )
      )
      .limit(1);
    if (propio.length > 0) continue;

    const { contact } = await getOrCreateContactByIdentity(organizationId, {
      identity: `${FB_PREFIX}${echo.psid}`,
      channel: "messenger",
      phone: null,
      waUserId: null,
      profileName: null,
    });
    const conversation = await getOrCreateConversation(organizationId, contact.id, {
      channel: "messenger",
    });

    const waTimestamp = new Date(Number(echo.timestamp) * 1000);
    const inserted = await db
      .insert(schema.message)
      .values({
        id: newId("message"),
        organizationId,
        conversationId: conversation.id,
        waMessageId: platformMessageId,
        direction: "out",
        type: echo.type,
        text: echo.text,
        status: "sent",
        origin: "manual",
        waTimestamp,
      })
      .onConflictDoNothing({
        target: [schema.message.organizationId, schema.message.waMessageId],
      })
      .returning();
    const message = inserted[0];
    if (!message) continue; // reintento del webhook

    await db
      .update(schema.conversation)
      .set({ lastMessageAt: waTimestamp, updatedAt: new Date() })
      .where(eq(schema.conversation.id, conversation.id));

    await db
      .update(schema.conversation)
      .set({
        aiEnabled: false,
        handoffAt: new Date(),
        handoffReason: "manual_reply",
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.conversation.id, conversation.id),
          sql`${schema.conversation.handoffAt} is null`
        )
      );

    publish(organizationId, {
      type: "message.new",
      data: { conversationId: conversation.id, message: serializeMessage(message, null) },
    });
    publish(organizationId, {
      type: "conversation.updated",
      data: { conversation: { id: conversation.id } },
    });
  }
}

async function ingestAll(events: MessengerInbound[]): Promise<void> {
  for (const evt of events) {
    const creds = await getMessengerCredentialsByPageId(evt.routeKey);

    if (!creds) {
      console.warn(
        `[messenger] evento para una cuenta desconocida (${evt.routeKey}): ` +
          "guarda la conexión en Configuración → Messenger para recibir mensajes"
      );
      continue;
    }
    // El súper-admin pudo haberle quitado Messenger a este cliente después de
    // que conectó la cuenta (Ajustes → Clientes) — sus mensajes se ignoran
    // sin que nadie tenga que desconectar nada a mano.
    if (!(await isChannelEnabledForOrg(creds.organizationId, "messenger"))) {
      continue;
    }

    const identity = `${FB_PREFIX}${evt.psid}`;
    // El perfil (nombre y foto) se pide al ver por primera vez al PSID y, mientras el contacto siga con el nombre de
    // respaldo, se reintenta cada hora. Un nombre ya real, o el que editó el operador, manda y no se vuelve a pedir.
    const profile =
      evt.profileName || !(await needsProfile(creds.organizationId, "messenger", identity))
        ? null
        : await fetchMessengerProfile(creds, evt.psid, { messageId: evt.messageId });
    const profileName = evt.profileName ?? profile?.name ?? null;

    const downloadableKind =
      evt.attachmentUrl &&
      (evt.type === "image" || evt.type === "video" || evt.type === "audio" || evt.type === "document" || evt.type === "sticker")
        ? evt.type
        : null;
    const downloaded = downloadableKind
      ? await downloadAttachmentUrl(evt.attachmentUrl!, downloadableKind)
      : null;

    await ingestInboundMessage({
      organizationId: creds.organizationId,
      identity: {
        identity,
        channel: "messenger",
        phone: null,
        waUserId: null,
        profileName,
        // Perezosa (máx. cada 7 días por contacto).
        photo: async () => {
          // Si ya se pidió el perfil para el nombre, la foto sale de esa misma respuesta.
          const url = (profile ?? (await fetchMessengerProfile(creds, evt.psid))).picUrl;
          return url ? downloadProfileImage(url) : null;
        },
      },
      // Prefijado para que no colisione jamás con un id de WhatsApp ni de
      // Instagram en el índice único de mensajes.
      waMessageId: `fb_${evt.messageId}`,
      type: evt.type,
      text: evt.text,
      timestamp: evt.timestamp,
      threadRef: evt.threadRef,
      media: downloaded
        ? {
            kind: downloadableKind!,
            waMediaId: null,
            mimeType: downloaded.mimeType,
            fileName: null,
            caption: null,
            payload: null,
            fetchStatus: "available",
            data: downloaded.data,
          }
        : null,
    });
  }
}
