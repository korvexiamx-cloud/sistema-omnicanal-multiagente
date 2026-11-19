import { refreshChannelPhoto } from "@/server/contacts/photo";
import { maybeAutoReact } from "@/server/reactions/messages";
import { notifyNewContact } from "@/server/notify/events";
import { detectFollowupPause } from "@/server/ai/followup-intent";
import { and, eq, sql } from "drizzle-orm";
import { autoAssignConversation } from "@/server/inbox/assign";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { readingOf } from "@/lib/doc-insight";
import { normalizeMx } from "@/lib/meta/client";
import { publish } from "@/server/events/bus";
import { dispatchEvent } from "@/server/automations/webhook";
import { getCredentialsByPhoneNumberId } from "@/server/whatsapp/credentials";
import { ensureAssetAvailable, readMediaFile, saveMediaFile } from "@/server/whatsapp/media";
import { transcribeAudio } from "@/lib/ai/speech";
import { resolveAudioForOrg } from "@/server/ai/audio-config";
import type { Channel } from "@/lib/channels";
import type {
  WebhookMediaPayload,
  WebhookMessage,
  WebhookReferral,
  WebhookValue,
} from "@/server/inbox/webhook";
import {
  getOrCreateContactByIdentity,
  resolveIdentity,
  type ResolvedIdentity,
} from "@/server/inbox/identity";
import { applyStatusUpdate } from "@/server/inbox/status";
import { onLeadActivity } from "@/server/inbox/lead-activity";
import { maybeRunAgentTurn } from "@/server/ai/trigger";
import { analyzeInboundAsset, isDocUnderstandingEnabled } from "@/server/documents/inbound";

/** Tipos de contenido soportados; el resto se ignora sin error. */
const SUPPORTED_TYPES = new Set([
  "text",
  "image",
  "audio",
  "video",
  "document",
  "sticker",
  "location",
  "contacts",
]);

/** Tipos con archivo binario en Graph (008). */
const BINARY_MEDIA_TYPES = new Set([
  "image",
  "video",
  "audio",
  "document",
  "sticker",
] as const);

type MediaInput = {
  kind: (typeof schema.mediaAsset.$inferSelect)["kind"];
  waMediaId: string | null;
  mimeType: string | null;
  fileName: string | null;
  caption: string | null;
  payload: unknown;
  fetchStatus: "available" | "pending";
  /**
   * Binario ya descargado (p. ej. Telegram, que no tiene un adaptador de
   * descarga on-demand como `ensureAssetAvailable` sobre Graph): si viene,
   * `attachMediaAsset` lo guarda en disco de una vez en lugar de dejarlo
   * `pending` para una descarga que nadie sabría hacer.
   */
  data?: Buffer;
};

/**
 * 008 — Extrae el adjunto de un mensaje del webhook (entrante o echo).
 * Tolerante: payload incompleto → null (el mensaje se conserva sin adjunto).
 */
export function mediaInputFrom(msg: WebhookMessage): MediaInput | null {
  if (msg.type === "location" && msg.location) {
    const { latitude, longitude } = msg.location;
    if (typeof latitude !== "number" || typeof longitude !== "number") {
      return null;
    }
    return {
      kind: "location",
      waMediaId: null,
      mimeType: null,
      fileName: null,
      caption: null,
      payload: msg.location,
      fetchStatus: "available",
    };
  }
  if (msg.type === "contacts" && Array.isArray(msg.contacts) && msg.contacts.length) {
    return {
      kind: "contacts",
      waMediaId: null,
      mimeType: null,
      fileName: null,
      caption: null,
      payload: msg.contacts,
      fetchStatus: "available",
    };
  }
  if ((BINARY_MEDIA_TYPES as Set<string>).has(msg.type)) {
    const media = msg[msg.type as "image" | "video" | "audio" | "document" | "sticker"] as
      | WebhookMediaPayload
      | undefined;
    if (!media?.id) return null;
    return {
      kind: msg.type as MediaInput["kind"],
      waMediaId: media.id,
      mimeType: media.mime_type ?? null,
      fileName: media.filename ?? null,
      caption: media.caption ?? null,
      payload: null,
      fetchStatus: "pending",
    };
  }
  return null;
}

/**
 * Crea el media_asset de un mensaje recién insertado y dispara la descarga en
 * segundo plano si hay binario. Jamás lanza hacia el webhook (FR-013).
 */
async function attachMediaAsset(
  organizationId: string,
  messageId: string,
  media: MediaInput
): Promise<typeof schema.mediaAsset.$inferSelect | null> {
  try {
    const db = getDb();
    const inserted = await db
      .insert(schema.mediaAsset)
      .values({
        id: newId("mediaAsset"),
        organizationId,
        kind: media.kind,
        waMediaId: media.waMediaId,
        mimeType: media.mimeType,
        fileName: media.fileName,
        caption: media.caption,
        payload: media.payload ?? null,
        fetchStatus: media.fetchStatus,
      })
      .returning();
    let asset = inserted[0];
    if (!asset) return null;
    await db
      .update(schema.message)
      .set({ mediaAssetId: asset.id })
      .where(eq(schema.message.id, messageId));
    if (media.data) {
      const storagePath = await saveMediaFile(organizationId, asset.id, media.data);
      const updated = await db
        .update(schema.mediaAsset)
        .set({
          storagePath,
          fileSize: media.data.byteLength,
          fetchStatus: "available",
          updatedAt: new Date(),
        })
        .where(eq(schema.mediaAsset.id, asset.id))
        .returning();
      asset = updated[0] ?? asset;
    } else if (asset.fetchStatus === "pending") {
      // Descarga in-process, sin bloquear la ingesta; on-demand reintenta.
      void ensureAssetAvailable(organizationId, asset.id).catch(() => {});
    }
    return asset;
  } catch (err) {
    console.warn(`[media] no se pudo registrar el adjunto de ${messageId}:`, err);
    return null;
  }
}

export async function getOrCreateConversation(
  organizationId: string,
  contactId: string,
  opts?: { channel?: Channel; threadRef?: string | null }
) {
  const db = getDb();
  const inserted = await db
    .insert(schema.conversation)
    .values({
      id: newId("conversation"),
      organizationId,
      contactId,
      channel: opts?.channel ?? "whatsapp",
      channelThreadRef: opts?.threadRef ?? null,
    })
    .onConflictDoNothing()
    .returning();
  if (inserted[0]) return inserted[0];

  const rows = await db
    .select()
    .from(schema.conversation)
    .where(
      and(
        eq(schema.conversation.organizationId, organizationId),
        eq(schema.conversation.contactId, contactId),
        eq(schema.conversation.isTest, false)
      )
    )
    .limit(1);
  const existing = rows[0];
  if (!existing) throw new Error("conversación no encontrada tras upsert");
  // 014: el hilo de la plataforma puede aparecer despues (o cambiar); se
  // guarda en cuanto se conoce para poder responder.
  if (opts?.threadRef && existing.channelThreadRef !== opts.threadRef) {
    await db
      .update(schema.conversation)
      .set({ channelThreadRef: opts.threadRef, updatedAt: new Date() })
      .where(eq(schema.conversation.id, existing.id));
    existing.channelThreadRef = opts.threadRef;
  }
  return existing;
}

/**
 * Procesa el `value` de un cambio `messages` del webhook: mensajes entrantes
 * (idempotentes por wa_message_id) y actualizaciones de estado.
 */
export async function processMessagesValue(value: WebhookValue): Promise<void> {
  const phoneNumberId = value.metadata?.phone_number_id;
  if (!phoneNumberId) return;

  const credentials = await getCredentialsByPhoneNumberId(phoneNumberId);
  if (!credentials) {
    // Caso típico: webhook/override configurado ANTES de guardar la conexión
    // en el wizard — el evento llega pero no hay a qué organización enrutarlo.
    console.warn(
      `[webhook] evento para phone_number_id desconocido (${phoneNumberId}): ` +
        "guarda la conexión en Configuración → WhatsApp para recibir mensajes"
    );
    return;
  }

  const organizationId = credentials.organizationId;

  for (const status of value.statuses ?? []) {
    await applyStatusUpdate(organizationId, status);
  }

  for (const msg of value.messages ?? []) {
    if (!SUPPORTED_TYPES.has(msg.type)) continue; // reacciones, etc.: ignorar
    const resolved = resolveIdentity(msg, value.contacts);
    if (!resolved) {
      // Mensaje sin NINGUNA identidad utilizable (ni teléfono ni BSUID):
      // registrar y descartar — jamás reventar el webhook (003).
      console.warn(
        `[webhook] mensaje ${msg.id} sin identidad utilizable (sin from ni from_user_id): descartado`
      );
      continue;
    }
    await ingestInboundMessage({
      organizationId,
      identity: resolved,
      waMessageId: msg.id,
      type: msg.type,
      text: msg.text?.body ?? null,
      timestamp: msg.timestamp,
      media: mediaInputFrom(msg),
      referral: msg.referral ?? null,
    });
  }
}

/**
 * 008 — Echoes de coexistence (`smb_message_echoes`): mensajes que el dueño
 * envió A MANO desde la app de WhatsApp Business del teléfono. Se registran
 * como salientes `origin='manual'` y pausan la IA (decisión del dueño
 * 2026-08-04). JAMÁS tocan la ventana de 24 h ni disparan al agente.
 */
export async function processEchoesValue(value: WebhookValue): Promise<void> {
  const phoneNumberId = value.metadata?.phone_number_id;
  if (!phoneNumberId) return;

  const credentials = await getCredentialsByPhoneNumberId(phoneNumberId);
  if (!credentials) {
    console.warn(
      `[webhook] echo para phone_number_id desconocido (${phoneNumberId}): descartado`
    );
    return;
  }

  // Meta documenta `message_echoes`; parser tolerante a `messages` (R1).
  const echoes = value.message_echoes ?? value.messages ?? [];
  for (const echo of echoes) {
    if (!SUPPORTED_TYPES.has(echo.type)) continue;
    if (!echo.to) {
      console.warn(`[webhook] echo ${echo.id} sin destinatario: descartado`);
      continue;
    }
    try {
      await ingestManualEcho(credentials.organizationId, echo);
    } catch (err) {
      // Un echo malformado jamás tumba el webhook (edge case del spec).
      console.error(`[webhook] error procesando echo ${echo.id}:`, err);
    }
  }
}

async function ingestManualEcho(
  organizationId: string,
  echo: WebhookMessage
): Promise<void> {
  const db = getDb();
  const identity = normalizeMx(echo.to!);

  const { contact } = await getOrCreateContactByIdentity(organizationId, {
    identity,
    phone: identity,
    waUserId: null,
    profileName: null,
  });
  const conversation = await getOrCreateConversation(organizationId, contact.id);

  const waTimestamp = toDate(echo.timestamp);

  // Idempotencia dura: los mensajes ya registrados (o echoes repetidos) no
  // duplican efectos — mismo wa_message_id → sin inserción ni handoff extra.
  const inserted = await db
    .insert(schema.message)
    .values({
      id: newId("message"),
      organizationId,
      conversationId: conversation.id,
      waMessageId: echo.id,
      direction: "out",
      type: echo.type,
      text: echo.text?.body ?? null,
      status: "sent",
      origin: "manual",
      waTimestamp,
    })
    .onConflictDoNothing({
      target: [schema.message.organizationId, schema.message.waMessageId],
    })
    .returning();
  const message = inserted[0];
  if (!message) {
    console.warn(
      `[webhook] wa_message_id duplicado en org ${organizationId}: ${echo.id}`
    );
    return; // duplicado
  }

  const mediaInput = mediaInputFrom(echo);
  const asset = mediaInput
    ? await attachMediaAsset(organizationId, message.id, mediaInput)
    : null;

  // Solo lastMessageAt: un mensaje del negocio NUNCA abre la ventana de 24 h.
  await db
    .update(schema.conversation)
    .set({ lastMessageAt: waTimestamp, updatedAt: new Date() })
    .where(eq(schema.conversation.id, conversation.id));

  // Pausa automática de la IA, idempotente y atómica (solo si no hay handoff).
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
      `[webhook] respuesta manual del dueño en ${conversation.id} — IA pausada (manual_reply)`
    );
  }

  publish(organizationId, {
    type: "message.new",
    data: {
      conversationId: conversation.id,
      message: serializeMessage(message, asset),
    },
  });
  publish(organizationId, {
    type: "conversation.updated",
    data: { conversation: { id: conversation.id } },
  });
}

export async function ingestInboundMessage(input: {
  organizationId: string;
  identity: ResolvedIdentity;
  waMessageId: string;
  type: string;
  text: string | null;
  timestamp: string;
  media?: MediaInput | null;
  /** 014: hilo en la plataforma de origen (solo Correo); null en el resto. */
  threadRef?: string | null;
  /** 016: origen del anuncio, si el mensaje vino de uno. */
  referral?: WebhookReferral | null;
}): Promise<void> {
  const db = getDb();
  const { organizationId } = input;

  const { contact, isNew } = await getOrCreateContactByIdentity(
    organizationId,
    input.identity
  );
  // Foto de perfil del canal (si lo entrega): segundo plano, jamás frena ni rompe la ingesta.
  if (input.identity.photo) void refreshChannelPhoto(contact, input.identity.photo);
  const conversation = await getOrCreateConversation(
    organizationId,
    contact.id,
    { channel: contact.channel, threadRef: input.threadRef ?? null }
  );

  const waTimestamp = toDate(input.timestamp);

  // Mensaje que viene de un anuncio Click-to-WhatsApp: por 72 h Meta no cobra lo que le mandemos. Se marca
  // SIEMPRE (no depende de la atribución a Meta) y jamás frena ni rompe la ingesta.
  if (input.referral) {
    await openAdWindow(conversation.id, waTimestamp).catch((err) =>
      console.warn(`[ingest] no pude marcar la ventana del anuncio: ${err}`)
    );
  }

  // Idempotencia dura: mismo wa_message_id → sin efectos adicionales.
  const inserted = await db
    .insert(schema.message)
    .values({
      id: newId("message"),
      organizationId,
      conversationId: conversation.id,
      waMessageId: input.waMessageId,
      direction: "in",
      type: input.type,
      text: input.text,
      status: "delivered",
      waTimestamp,
    })
    .onConflictDoNothing({
      target: [schema.message.organizationId, schema.message.waMessageId],
    })
    .returning();
  const message = inserted[0];
  if (!message) {
    console.warn(
      `[webhook] wa_message_id duplicado en org ${organizationId}: ${input.waMessageId}`
    );
    return; // duplicado
  }

  const asset = input.media
    ? await attachMediaAsset(organizationId, message.id, input.media)
    : null;

  // Contacto bloqueado en el CRM: el mensaje se guarda para el historial y nada más.
  // Sin contador de no leídos, sin avisos en vivo, sin asignación, sin actividad de
  // lead (tareas/escalamientos automáticos), sin webhooks de salida y sin agente.
  if (contact.blockedAt) {
    await db
      .update(schema.conversation)
      .set({ lastInboundAt: waTimestamp, lastMessageAt: waTimestamp, updatedAt: new Date() })
      .where(eq(schema.conversation.id, conversation.id));
    return;
  }

  await db
    .update(schema.conversation)
    .set({
      lastInboundAt: waTimestamp,
      lastMessageAt: waTimestamp,
      unreadCount: sql`${schema.conversation.unreadCount} + 1`,
      // El cliente respondió: se acabó la espera que esperaban retargeting y
      // seguimiento por inactividad — sin esto, en cuanto vuelva a quedarse
      // callado se le mandaría un recordatorio de inmediato (contador viejo).
      retargetingSentAt: null,
      inactivityRemindersSent: 0,
      // "no quiero" / "estoy evaluando": nada de seguimientos automáticos.
      // Solo se marca aquí; lo reactiva un humano.
      ...(detectFollowupPause(input.text) ? { followupsPausedAt: new Date() } : {}),
      updatedAt: new Date(),
    })
    .where(eq(schema.conversation.id, conversation.id));

  // Asignación por turnos (si la organización la activó): solo a conversaciones
  // que nadie ha tomado — una ya asignada conserva a su agente.
  if (!conversation.assignedUserId) {
    await autoAssignConversation(
      organizationId,
      conversation.id,
      conversation.assignedTeamId
    ).catch((err) => console.error("[asignar] falló:", err));
  }

  await onLeadActivity(organizationId, contact.id, waTimestamp);

  publish(organizationId, {
    type: "message.new",
    data: {
      conversationId: conversation.id,
      message: serializeMessage(message, asset),
    },
  });
  publish(organizationId, {
    type: "conversation.updated",
    data: { conversation: { id: conversation.id } },
  });

  if (isNew) {
    void notifyNewContact(organizationId, {
      contactId: contact.id,
      name: contact.name,
      channel: contact.channel,
      conversationId: conversation.id,
      isTest: conversation.isTest,
    });
    void dispatchEvent(organizationId, "contact.created", {
      contact: {
        id: contact.id,
        name: contact.name,
        phone: contact.phone,
        identity: contact.waIdentity,
        channel: contact.channel,
      },
      conversationId: conversation.id,
    });
  }

  // Webhook de salida (n8n y similares): fire-and-forget, nunca frena la ingesta.
  void dispatchEvent(organizationId, "message.received", {
    conversationId: conversation.id,
    channel: contact.channel,
    aiEnabled: conversation.aiEnabled && !conversation.handoffAt,
    contact: {
      id: contact.id,
      name: contact.name,
      phone: contact.phone,
      identity: contact.waIdentity,
    },
    message: {
      id: message.id,
      type: input.type,
      text: input.text,
      timestamp: waTimestamp.toISOString(),
    },
  });

  // Reacción automática (Messenger/Instagram) si el negocio la encendió: sin esperar y sin frenar la ingesta.
  void maybeAutoReact({
    organizationId,
    messageId: message.id,
    channel: conversation.channel,
    text: input.text,
    aiPaused: !conversation.aiEnabled || Boolean(conversation.handoffAt),
    isTest: conversation.isTest,
  });

  // Nota de voz: sin texto no hay nada que darle al agente (el historial se
  // filtra por `m.text`), así que el turno espera a la transcripción en vez
  // de correr en vacío. Sin AUDIO_API_KEY, el mensaje queda igual guardado
  // (se ve en la bandeja) pero el agente lo ignora, como cualquier adjunto.
  const audio = input.type === "audio" && asset ? await resolveAudioForOrg(organizationId) : null;
  if (audio && asset) {
    void transcribeInboundAudio(
      organizationId,
      conversation.id,
      message.id,
      asset,
      audio.apiKey
    ).catch(
      (err) => console.warn(`[voz] transcripción de ${message.id} falló:`, err)
    );
    return;
  }

  // PDF, CSV/texto, Excel, Word, foto o video: el sistema los lee ANTES (sin IA) y el agente recibe lo que dicen.
  // La lectura tiene tope de tiempo; si no se puede leer, el turno corre igual.
  if (
    asset &&
    !conversation.isTest &&
    (asset.kind === "image" || asset.kind === "document" || asset.kind === "video") &&
    (await isDocUnderstandingEnabled(organizationId))
  ) {
    void analyzeInboundAsset(organizationId, asset.id)
      .catch(() => null)
      .then(() => publishReading(organizationId, conversation.id, message.id, asset.id))
      .catch(() => null)
      .then(() => maybeRunAgentTurn(conversation.id));
    return;
  }

  await maybeRunAgentTurn(conversation.id);
}

/** Avisa a la Bandeja (SSE) que el mensaje ya trae la lectura del archivo, para que aparezca el chip sin recargar. */
async function publishReading(organizationId: string, conversationId: string, messageId: string, assetId: string): Promise<void> {
  const db = getDb();
  const [row] = await db
    .select({ message: schema.message, media: schema.mediaAsset })
    .from(schema.message)
    .innerJoin(schema.mediaAsset, eq(schema.message.mediaAssetId, schema.mediaAsset.id))
    .where(scoped(schema.message.organizationId, organizationId, eq(schema.message.id, messageId), eq(schema.mediaAsset.id, assetId)))
    .limit(1);
  if (!row?.media.analysis) return;
  publish(organizationId, {
    type: "message.updated",
    data: { conversationId, message: serializeMessage(row.message, row.media) },
  });
}

/**
 * Descarga (si hace falta) y transcribe una nota de voz entrante, guarda el
 * texto en el mensaje y recién entonces dispara el turno del agente — jamás
 * bloquea el webhook ni lo tumba si el proveedor de voz falla.
 */
async function transcribeInboundAudio(
  organizationId: string,
  conversationId: string,
  messageId: string,
  asset: typeof schema.mediaAsset.$inferSelect,
  apiKey: string
): Promise<void> {
  // Si no se puede transcribir, el turno corre igual: el agente le pide al cliente
  // que escriba en vez de dejarlo sin respuesta.
  let ready: Awaited<ReturnType<typeof ensureAssetAvailable>>;
  let result: Awaited<ReturnType<typeof transcribeAudio>>;
  try {
    ready = await ensureAssetAvailable(organizationId, asset.id);
    if (!ready || ready.fetchStatus !== "available") {
      await maybeRunAgentTurn(conversationId);
      return;
    }

    const data = await readMediaFile(organizationId, asset.id);
    result = await transcribeAudio(data, ready.mimeType ?? "audio/ogg", apiKey, organizationId);
    // Un tropiezo pasajero del proveedor (límite, caída, red) no debe costarle al cliente su audio: un reintento.
    if (!result.ok && result.retryable) {
      await new Promise((r) => setTimeout(r, 1500));
      result = await transcribeAudio(data, ready.mimeType ?? "audio/ogg", apiKey, organizationId);
    }
  } catch (err) {
    // Archivo ilegible, descarga que falla, red: el turno corre igual (el agente pide que escriba).
    console.warn(`[voz] el audio ${asset.id} no se pudo leer/transcribir:`, err);
    await maybeRunAgentTurn(conversationId);
    return;
  }
  if (!result.ok) {
    console.warn(`[voz] no se pudo transcribir ${asset.id}: ${result.detail}`);
    await maybeRunAgentTurn(conversationId);
    return;
  }

  const db = getDb();
  const updated = await db
    .update(schema.message)
    .set({ text: result.text })
    .where(eq(schema.message.id, messageId))
    .returning();
  const message = updated[0];
  if (!message) return;

  publish(organizationId, {
    type: "message.updated",
    data: { conversationId, message: serializeMessage(message, ready) },
  });

  await maybeRunAgentTurn(conversationId);
}

function toDate(timestamp: string): Date {
  const n = Number(timestamp);
  if (Number.isFinite(n) && n > 0) return new Date(n * 1000);
  return new Date();
}

export function serializeMessage(
  m: typeof schema.message.$inferSelect,
  media: typeof schema.mediaAsset.$inferSelect | null = null
) {
  return {
    id: m.id,
    conversationId: m.conversationId,
    direction: m.direction,
    type: m.type,
    text: m.text,
    status: m.status,
    /** Motivo del fallo, ya traducido a algo accionable (`describeSendError`). */
    error: m.error,
    aiGenerated: m.aiGenerated,
    sentByUserId: m.sentByUserId,
    origin: m.origin,
    reactionIn: m.reactionIn,
    reactionOut: m.reactionOut,
    media: media
      ? {
          assetId: media.id,
          kind: media.kind,
          mimeType: media.mimeType,
          fileName: media.fileName,
          fileSize: media.fileSize,
          caption: media.caption,
          fetchStatus: media.fetchStatus,
          payload: media.payload,
          reading: readingOf(media.analysis),
        }
      : null,
    createdAt: (m.waTimestamp ?? m.createdAt).toISOString(),
  };
}


/** Horas que Meta regala por cada clic en un anuncio Click-to-WhatsApp. */
const AD_FREE_WINDOW_HOURS = 72;

/** Abre (o renueva, nunca acorta) la ventana gratis de 72 h de esta conversación. */
async function openAdWindow(conversationId: string, from: Date): Promise<void> {
  const until = new Date(from.getTime() + AD_FREE_WINDOW_HOURS * 3_600_000);
  await getDb()
    .update(schema.conversation)
    .set({ adWindowUntil: sql`greatest(coalesce(${schema.conversation.adWindowUntil}, ${until.toISOString()}::timestamp), ${until.toISOString()}::timestamp)` })
    .where(eq(schema.conversation.id, conversationId));
}
