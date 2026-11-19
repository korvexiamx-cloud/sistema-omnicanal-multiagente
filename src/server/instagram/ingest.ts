import { explainProfileError, pickDisplayName } from "@/lib/profile-lookup";
import { applyCustomerReaction } from "@/server/reactions/messages";
import { reactionEmoji } from "@/lib/reactions";
import { needsProfile } from "@/server/inbox/profile-retry";
import type { ProfileLookup } from "@/server/messenger/send";
import { and, eq, inArray, sql } from "drizzle-orm";
import { processMetaComments } from "@/server/comments/ingest";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { isChannelEnabledForOrg } from "@/server/channels/enabled";
import { publish } from "@/server/events/bus";
import { getOrCreateContactByIdentity, IG_PREFIX } from "@/server/inbox/identity";
import {
  getOrCreateConversation,
  ingestInboundMessage,
  serializeMessage,
} from "@/server/inbox/ingest";
import { downloadAttachmentUrl } from "@/server/inbox/remote-media";
import { downloadProfileImage } from "@/server/inbox/profile-photo";
import {
  getInstagramCredentialsByIgUserId,
  type InstagramCredentials,
} from "@/server/instagram/credentials";

/**
 * 014 — Adaptadores de entrada del canal de Instagram.
 *
 * Meta manda `entry[].messaging[]` al estilo Messenger. Se normaliza aquí y de
 * ahí en adelante corre el núcleo de ingesta que resuelve contacto,
 * conversación, idempotencia y bus de eventos.
 */

/** Tipos de adjunto de Instagram → tipo de mensaje del CRM. */
function attachmentKind(type: string | undefined): string {
  switch (type) {
    case "image":
      return "image";
    case "video":
      return "video";
    case "audio":
      return "audio";
    case "file":
    case "document":
      return "document";
    default:
      return "unsupported";
  }
}

function isDownloadableKind(
  type: string
): type is "image" | "video" | "audio" | "document" {
  return type === "image" || type === "video" || type === "audio" || type === "document";
}

type MetaIgPayload = {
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
        attachments?: Array<{ type?: string; payload?: { url?: string } }>;
      };
      reaction?: { mid?: string; action?: string; emoji?: string; reaction?: string };
    }>;
  }>;
};

export async function processMetaInstagramPayload(
  payload: unknown
): Promise<void> {
  const body = payload as MetaIgPayload;
  if (body.object !== "instagram") return;

  // Comentarios de publicaciones (campo `comments`): van aparte de los DM.
  await processMetaComments(payload).catch((err) =>
    console.error("[comentarios] error procesando comentarios de Instagram:", err)
  );

  for (const entry of body.entry ?? []) {
    const igUserId = entry.id;
    if (!igUserId) continue;

    const creds = await getInstagramCredentialsByIgUserId(igUserId);
    if (!creds) {
      console.warn(
        `[ig] evento para IG_ID desconocido (${igUserId}): ` +
          "guarda la conexion en Configuracion -> Instagram para recibir mensajes"
      );
      continue;
    }
    if (!(await isChannelEnabledForOrg(creds.organizationId, "instagram"))) continue;
    for (const m of entry.messaging ?? []) {
      // Reacción del cliente a un mensaje (campo `messaging_reactions`): no es un mensaje nuevo.
      if (m.reaction?.mid) {
        await applyCustomerReaction({
          organizationId: creds.organizationId,
          channel: "instagram",
          mid: m.reaction.mid,
          emoji: reactionEmoji(m.reaction),
        }).catch((err) => console.error("[ig] error procesando reacción:", err));
        continue;
      }
      const mid = m.message?.mid;
      if (!mid) continue;
      const text =
        typeof m.message?.text === "string" && m.message.text.length > 0
          ? m.message.text
          : null;
      const attachment = m.message?.attachments?.[0];
      const type = text ? "text" : attachment ? attachmentKind(attachment.type) : null;
      if (!type) continue; // ni texto ni adjunto: no hay nada que ingerir
      const timestamp = String(
        m.timestamp ? Math.floor(m.timestamp / 1000) : Math.floor(Date.now() / 1000)
      );

      // Coexistence: el dueño respondió a mano desde la app de Instagram o
      // Meta Business Suite. El remitente aquí es la CUENTA DEL NEGOCIO; el
      // cliente es `recipient.id` (issue #60 upstream). Solo se cubre el
      // texto: un adjunto mandado a mano no trae caso de uso claro todavía.
      if (m.message?.is_echo) {
        if (!text) continue;
        const customerIgsid = m.recipient?.id;
        if (!customerIgsid) continue;
        await ingestInstagramManualEcho({
          organizationId: creds.organizationId,
          igsid: customerIgsid,
          platformMessageId: `ig_${mid}`,
          rawMessageId: mid,
          text,
          timestamp,
        });
        continue;
      }

      const igsid = m.sender?.id;
      if (!igsid) continue;

      const downloadableKind = isDownloadableKind(type) ? type : null;
      const downloaded =
        downloadableKind && attachment?.payload?.url
          ? await downloadAttachmentUrl(attachment.payload.url, downloadableKind)
          : null;

      // El perfil se pide al ver por primera vez al IGSID y, mientras siga con el nombre de respaldo, se reintenta cada hora
      // (antes se pedía en CADA mensaje y, si fallaba, fallaba en silencio).
      const igProfile = (await needsProfile(creds.organizationId, "instagram", `${IG_PREFIX}${igsid}`))
        ? await fetchMetaInstagramProfile(creds, igsid, { messageId: mid })
        : null;
      await ingestInboundMessage({
        organizationId: creds.organizationId,
        identity: {
          identity: `${IG_PREFIX}${igsid}`,
          channel: "instagram",
          phone: null,
          waUserId: null,
          // Meta no manda nombre en el webhook del DM: se consulta aparte
          // (issue #60) — con respaldo a null si el perfil es privado, la
          // red falla o el token no tiene el scope.
          profileName: igProfile?.name ?? null,
          // La URL de Meta caduca: se descarga y se guarda al refrescar (máx. cada 7 días; sin foto, cada hora).
          photo: async () => {
            const url = (igProfile ?? (await fetchMetaInstagramProfile(creds, igsid))).picUrl;
            return url ? downloadProfileImage(url) : null;
          },
        },
        waMessageId: `ig_${mid}`,
        type,
        text,
        timestamp,
        threadRef: null,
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
}

/**
 * Perfil del que escribe (`name`, `username`, `profile_pic`). `profile_pic` es una URL temporal del CDN de Meta: quien la
 * use debe descargarla ya. Igual que en Messenger, Meta solo lo entrega a las personas sin rol en la app si la app tiene el
 * acceso avanzado a `instagram_manage_messages`. Si no hay nombre se intenta con quién mandó el mensaje (`from.username`);
 * si tampoco, el motivo queda en el log. Cualquier fallo degrada a nulos, jamás revienta la ingesta.
 */
export async function fetchMetaInstagramProfile(
  creds: InstagramCredentials,
  igsid: string,
  opts: { messageId?: string | null } = {}
): Promise<ProfileLookup> {
  const base = process.env.IG_GRAPH_BASE_URL ?? "https://graph.instagram.com";
  const version = process.env.META_GRAPH_API_VERSION ?? "v25.0";
  const get = async (path: string): Promise<{ ok: boolean; status: number; json: Record<string, unknown> | null }> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const res = await fetch(`${base}/${version}/${path}`, {
        headers: { Authorization: `Bearer ${creds.token}` },
        signal: controller.signal,
      });
      const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      return { ok: res.ok, status: res.status, json };
    } catch {
      return { ok: false, status: 0, json: null };
    } finally {
      clearTimeout(timer);
    }
  };

  let name: string | null = null;
  let picUrl: string | null = null;
  let error: string | null = null;
  const profile = await get(`${igsid}?fields=name,username,profile_pic`);
  if (profile.ok && profile.json) {
    const j = profile.json as { name?: string; username?: string; profile_pic?: string };
    name = pickDisplayName({ name: j.name, username: j.username });
    picUrl = typeof j.profile_pic === "string" && j.profile_pic ? j.profile_pic : null;
  } else {
    const e = (profile.json as { error?: { code?: number; message?: string; error_subcode?: number } } | null)?.error;
    error = explainProfileError("instagram", {
      status: profile.status,
      code: e?.code ?? null,
      subcode: e?.error_subcode ?? null,
      message: e?.message ?? null,
    });
    console.warn(`[instagram] Meta no entregó el perfil de ${igsid}: ${error}`, e?.message ?? "");
  }
  if (!name && opts.messageId) {
    const msg = await get(`${encodeURIComponent(opts.messageId)}?fields=from`);
    const from = (msg.json as { from?: { username?: string } } | null)?.from;
    if (msg.ok && from?.username?.trim()) name = pickDisplayName({ username: from.username });
  }
  if (name) return { name, picUrl, error: null };
  return {
    name: null,
    picUrl,
    error: error ?? "Meta no devolvió el nombre de esta persona (a la app le falta el acceso avanzado a instagram_manage_messages).",
  };
}

/**
 * Coexistence (issue #60, equivalente al de 008 para WhatsApp): un mensaje
 * que el dueño mandó a mano desde su celular o Meta Business Suite. Se
 * registra como saliente y pausa la IA — nunca abre la ventana de 24 h (no
 * es un mensaje del cliente) y es idempotente por `waMessageId`.
 */
async function ingestInstagramManualEcho(input: {
  organizationId: string;
  igsid: string;
  platformMessageId: string;
  /** `mid` tal cual lo manda Meta: así se guardan los envíos propios (send.ts). */
  rawMessageId: string;
  text: string;
  timestamp: string;
}): Promise<void> {
  const db = getDb();

  // Meta devuelve como echo TAMBIÉN lo que mandó la propia plataforma (el
  // agente o una respuesta desde la bandeja). Esos envíos ya están guardados
  // con el id crudo que devolvió la API de envío; sin este cruce el echo se
  // tomaba por una respuesta manual del dueño y pausaba la IA tras su primer
  // mensaje.
  const propio = await db
    .select({ id: schema.message.id })
    .from(schema.message)
    .where(
      and(
        eq(schema.message.organizationId, input.organizationId),
        inArray(schema.message.waMessageId, [input.rawMessageId, input.platformMessageId])
      )
    )
    .limit(1);
  if (propio.length > 0) return;

  const { contact } = await getOrCreateContactByIdentity(input.organizationId, {
    identity: `${IG_PREFIX}${input.igsid}`,
    channel: "instagram",
    phone: null,
    waUserId: null,
    profileName: null,
  });
  const conversation = await getOrCreateConversation(
    input.organizationId,
    contact.id,
    { channel: "instagram" }
  );

  const waTimestamp = new Date(Number(input.timestamp) * 1000);
  const inserted = await db
    .insert(schema.message)
    .values({
      id: newId("message"),
      organizationId: input.organizationId,
      conversationId: conversation.id,
      waMessageId: input.platformMessageId,
      direction: "out",
      type: "text",
      text: input.text,
      status: "sent",
      origin: "manual",
      waTimestamp,
    })
    .onConflictDoNothing({
      target: [schema.message.organizationId, schema.message.waMessageId],
    })
    .returning();
  const message = inserted[0];
  if (!message) return; // duplicado (reintento del webhook)

  await db
    .update(schema.conversation)
    .set({ lastMessageAt: waTimestamp, updatedAt: new Date() })
    .where(eq(schema.conversation.id, conversation.id));

  const paused = await db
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
    )
    .returning();
  if (paused[0]) {
    console.warn(
      `[ig] respuesta manual del dueño en ${conversation.id} — IA pausada (manual_reply)`
    );
  }

  publish(input.organizationId, {
    type: "message.new",
    data: { conversationId: conversation.id, message: serializeMessage(message, null) },
  });
  publish(input.organizationId, {
    type: "conversation.updated",
    data: { conversation: { id: conversation.id } },
  });
}
