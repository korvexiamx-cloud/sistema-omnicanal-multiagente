import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { graphRequest, MetaApiError, normalizeRecipient } from "@/lib/meta/client";
import { destinatarioMeta, type Destinatario } from "@/lib/meta/destinatario";
import { publish } from "@/server/events/bus";
import {
  getCredentialsByOrg,
  markReconnectRequired,
  type Credentials,
} from "@/server/whatsapp/credentials";
import { isWindowOpen } from "@/server/inbox/window";
import { IG_PREFIX } from "@/server/inbox/identity";
import {
  getInstagramCredentialsByOrg,
  markInstagramReconnectRequired,
  type InstagramCredentials,
} from "@/server/instagram/credentials";
import { sendInstagramAudio, sendInstagramMedia, sendInstagramText } from "@/server/instagram/send";
import { FB_PREFIX } from "@/server/inbox/identity";
import {
  getMessengerCredentialsByOrg,
  markMessengerReconnectRequired,
  type MessengerCredentials,
} from "@/server/messenger/credentials";
import { describeMetaError, sendMessengerAudio, sendMessengerMedia, sendMessengerText } from "@/server/messenger/send";
import { MAIL_PREFIX, TG_PREFIX } from "@/server/inbox/identity";
import { WEBCHAT_PREFIX } from "@/lib/webchat";
import {
  getEmailCredentialsByOrg,
  markEmailReconnectRequired,
  type EmailCredentials,
} from "@/server/email/credentials";
import { sendEmailText } from "@/server/email/send";
import { EmailError } from "@/server/email/client";
import {
  getTelegramCredentialsByOrg,
  markTelegramReconnectRequired,
  type TelegramCredentials,
} from "@/server/telegram/credentials";
import { sendTelegramMediaMessage, sendTelegramText } from "@/server/telegram/send";
import { TelegramApiError } from "@/server/telegram/client";
import {
  capabilitiesFor,
  textFits,
  windowClosedMessage,
} from "@/server/channels/capabilities";
import { isChannelEnabledForOrg } from "@/server/channels/enabled";
import { serializeMessage } from "@/server/inbox/ingest";
import {
  saveMediaFile,
  uploadGraphMedia,
  validateOutgoing,
} from "@/server/whatsapp/media";
import { getEnv } from "@/lib/env";
import { dispatchEvent } from "@/server/automations/webhook";
import { toMetaJpeg } from "@/server/inbox/meta-image";
import { markConversationSeen } from "@/server/inbox/typing";
import { signVoiceMediaToken } from "@/lib/meta/public-media-token";


import { getAgent } from "@/server/agents/resolve";
/** Error tipado del envío; `code` mapea a HTTP en la capa de API. */
export class SendError extends Error {
  code:
    | "sandbox_violation"
    | "contact_blocked"
    | "not_connected"
    | "reconnect_required"
    | "window_closed"
    | "meta_error"
    | "meta_unavailable"
    | "upload_failed";
  /** 008: presente cuando el fallo ocurrió TRAS persistir el mensaje (failed). */
  messageId?: string;

  constructor(code: SendError["code"], message: string) {
    super(message);
    this.name = "SendError";
    this.code = code;
  }
}

type SendResult = { messageId: string };

type SendTarget = {
  conversation: typeof schema.conversation.$inferSelect;
  /** null cuando el destino no es WhatsApp (014). */
  credentials: Credentials | null;
  /** El destinatario en la forma que Meta espera: `to` o `recipient`. */
  destinatario: Destinatario;
  /** El identificador a secas, para lo que no arma un payload de Graph. */
  recipient: string;
  /** 014: presente solo en conversaciones de Instagram. */
  instagram?: InstagramCredentials;
  /** 017: presente solo en conversaciones de Messenger. */
  messenger?: MessengerCredentials;
  /** Presente solo en conversaciones de Telegram. */
  telegram?: TelegramCredentials;
  /** Presente solo en conversaciones del Chat web (no hay credenciales: el widget recoge el mensaje guardado). */
  webchat?: true;
  /** Presente solo en conversaciones de Correo. */
  email?: EmailCredentials;
};

/**
 * Pre-flight común de todo envío por la conversación (008): existencia +
 * tenant, sandbox del Laboratorio (ASERCIÓN DURA, FR-031: jamás toca la API
 * real), ventana de 24 h, credenciales y destinatario.
 */
async function prepareSend(
  conversationId: string,
  organizationId: string
): Promise<SendTarget> {
  const db = getDb();
  const rows = await db
    .select({
      conversation: schema.conversation,
      contact: schema.contact,
    })
    .from(schema.conversation)
    .innerJoin(
      schema.contact,
      eq(schema.conversation.contactId, schema.contact.id)
    )
    .where(eq(schema.conversation.id, conversationId))
    .limit(1);
  const row = rows[0];
  if (!row || row.conversation.organizationId !== organizationId) {
    throw new SendError("meta_error", "Conversación no encontrada");
  }

  if (row.conversation.isTest) {
    throw new SendError(
      "sandbox_violation",
      "Conversación de prueba del Laboratorio: el envío real está prohibido"
    );
  }

  // Contacto bloqueado en el CRM: NADA sale por ningún canal (agente, seguimientos,
  // recordatorios, cobros, difusión, respuestas manuales). Se comprueba aquí, en el
  // pre-flight común de todo envío, no solo ocultando botones.
  if (row.contact.blockedAt) {
    throw new SendError("contact_blocked", "Contacto bloqueado: no se le envía nada desde el CRM");
  }

  // 014: Instagram tiene su propio transporte, su propia ventana y NO tiene
  // plantillas. Se resuelve antes que las credenciales de WhatsApp para no
  // exigirle a una instancia de solo-Instagram un numero conectado.
  if (row.conversation.channel === "instagram") {
    // Una conversacion de un canal apagado puede existir (se apago despues de
    // recibirla): falla claro en vez de intentar un transporte que no aplica.
    if (!(await isChannelEnabledForOrg(organizationId, "instagram"))) {
      throw new SendError(
        "not_connected",
        "El canal de Instagram no está disponible para esta organización"
      );
    }
    const igCreds = await getInstagramCredentialsByOrg(organizationId);
    if (!igCreds) {
      throw new SendError(
        "not_connected",
        "No hay cuenta de Instagram conectada"
      );
    }
    if (igCreds.status === "reconnect_required") {
      throw new SendError(
        "reconnect_required",
        "El token de Instagram expiró: reconecta la cuenta en Configuración"
      );
    }
    const igRecipient = row.contact.waIdentity.startsWith(IG_PREFIX)
      ? row.contact.waIdentity.slice(IG_PREFIX.length)
      : row.contact.waIdentity;
    return {
      conversation: row.conversation,
      credentials: null,
      // Instagram no pasa por la Graph API de WhatsApp; el campo existe para
      // cumplir el tipo y su camino de envío no lo mira.
      destinatario: { to: igRecipient },
      recipient: igRecipient,
      instagram: igCreds,
    };
  }

  // 017: Messenger, mismo trato que Instagram: transporte propio, ventana
  // propia (con etiqueta fuera de ella) y sin plantillas.
  if (row.conversation.channel === "messenger") {
    if (!(await isChannelEnabledForOrg(organizationId, "messenger"))) {
      throw new SendError(
        "not_connected",
        "El canal de Messenger no está disponible para esta organización"
      );
    }
    const fbCreds = await getMessengerCredentialsByOrg(organizationId);
    if (!fbCreds) {
      throw new SendError(
        "not_connected",
        "No hay página de Facebook conectada"
      );
    }
    if (fbCreds.status === "reconnect_required") {
      throw new SendError(
        "reconnect_required",
        "El token de la página expiró: reconecta Messenger en Configuración"
      );
    }
    const fbRecipient = row.contact.waIdentity.startsWith(FB_PREFIX)
      ? row.contact.waIdentity.slice(FB_PREFIX.length)
      : row.contact.waIdentity;
    return {
      conversation: row.conversation,
      credentials: null,
      // Messenger tampoco pasa por la Graph API de WhatsApp.
      destinatario: { to: fbRecipient },
      recipient: fbRecipient,
      messenger: fbCreds,
    };
  }

  // Telegram: transporte propio, sin ventana ni plantillas — chat_id es el
  // destinatario a secas.
  if (row.conversation.channel === "telegram") {
    if (!(await isChannelEnabledForOrg(organizationId, "telegram"))) {
      throw new SendError(
        "not_connected",
        "El canal de Telegram no está disponible para esta organización"
      );
    }
    const tgCreds = await getTelegramCredentialsByOrg(organizationId);
    if (!tgCreds) {
      throw new SendError("not_connected", "No hay bot de Telegram conectado");
    }
    if (tgCreds.status === "reconnect_required") {
      throw new SendError(
        "reconnect_required",
        "El token del bot expiró o fue revocado: reconéctalo en Configuración"
      );
    }
    const chatId = row.contact.waIdentity.startsWith(TG_PREFIX)
      ? row.contact.waIdentity.slice(TG_PREFIX.length)
      : row.contact.waIdentity;
    return {
      conversation: row.conversation,
      credentials: null,
      destinatario: { to: chatId },
      recipient: chatId,
      telegram: tgCreds,
    };
  }

  // Chat web: no hay plataforma externa; el mensaje queda guardado y el widget de la página lo recoge.
  if (row.conversation.channel === "webchat") {
    if (!(await isChannelEnabledForOrg(organizationId, "webchat"))) {
      throw new SendError("not_connected", "El Chat web no está disponible para esta organización");
    }
    const visitor = row.contact.waIdentity.startsWith(WEBCHAT_PREFIX)
      ? row.contact.waIdentity.slice(WEBCHAT_PREFIX.length)
      : row.contact.waIdentity;
    return {
      conversation: row.conversation,
      credentials: null,
      destinatario: { to: visitor },
      recipient: visitor,
      webchat: true,
    };
  }

  // Correo: SMTP propio, sin ventana ni plantillas — el destinatario es la
  // dirección del contacto.
  if (row.conversation.channel === "email") {
    if (!(await isChannelEnabledForOrg(organizationId, "email"))) {
      throw new SendError("not_connected", "El canal de Correo no está disponible para esta organización");
    }
    const mailCreds = await getEmailCredentialsByOrg(organizationId);
    if (!mailCreds) {
      throw new SendError("not_connected", "No hay una casilla de correo conectada");
    }
    if (mailCreds.status === "reconnect_required") {
      throw new SendError(
        "reconnect_required",
        "La casilla de correo rechazó la contraseña: reconéctala en Canales → Correo"
      );
    }
    const to = row.contact.waIdentity.startsWith(MAIL_PREFIX)
      ? row.contact.waIdentity.slice(MAIL_PREFIX.length)
      : row.contact.waIdentity;
    return {
      conversation: row.conversation,
      credentials: null,
      destinatario: { to },
      recipient: to,
      email: mailCreds,
    };
  }

  // El nucleo no decide la politica: la consulta. WhatsApp exige plantilla
  // fuera de ventana; Instagram etiqueta y sigue; otro canal podria no tener
  // ventana en absoluto.
  const caps = capabilitiesFor(row.conversation.channel);
  if (
    caps.windowMs !== null &&
    caps.outsideWindow === "template" &&
    !isWindowOpen(row.conversation.lastInboundAt)
  ) {
    throw new SendError(
      "window_closed",
      windowClosedMessage(row.conversation.channel)
    );
  }

  const credentials = await getCredentialsByOrg(organizationId);
  if (!credentials) {
    throw new SendError("not_connected", "No hay número de WhatsApp conectado");
  }
  if (credentials.status === "reconnect_required") {
    throw new SendError(
      "reconnect_required",
      "El token de WhatsApp expiró: reconecta el número en Configuración"
    );
  }

  /**
   * 003 — El destinatario, en el campo que Meta espera para cada forma.
   *
   * Un teléfono va en `to`; un BSUID va en `recipient` con
   * `recipient_type: "individual"`. Se mandaba el BSUID en `to` y Meta
   * respondía 131026, que en la bandeja se lee como si el número del cliente
   * no existiera.
   */
  const destinatario = destinatarioMeta(
    row.contact.phone ? normalizeRecipient(row.contact.phone) : null,
    row.contact.waUserId
  );
  const recipient = destinatario
    ? "to" in destinatario
      ? destinatario.to
      : destinatario.recipient
    : null;
  if (!destinatario || !recipient) {
    throw new SendError(
      "meta_error",
      "El contacto no tiene teléfono ni identidad de WhatsApp utilizable"
    );
  }

  return { conversation: row.conversation, credentials, destinatario, recipient };
}

async function persistOutbound(input: {
  organizationId: string;
  conversationId: string;
  waMessageId: string | null;
  type: string;
  text: string | null;
  /**
   * 014: 'sent' existe porque no todos los canales confirman por webhook.
   * WhatsApp entra como 'pending' y avanza con los `statuses` de Meta;
   * Instagram no manda ese evento salvo que se suscriba aparte, asi que la
   * aceptacion de la plataforma ES la confirmacion. Sin esto el mensaje se
   * queda con el reloj puesto para siempre aunque ya se haya entregado.
   */
  status: "pending" | "sent" | "failed";
  error?: string | null;
  aiGenerated?: boolean;
  /** Humano del CRM que lo mandó (NULL: IA / teléfono). */
  sentByUserId?: string | null;
  origin: "ai" | "operator";
  mediaAssetId?: string | null;
  media?: typeof schema.mediaAsset.$inferSelect | null;
}): Promise<string> {
  // Responde una PERSONA desde el CRM: Facebook/Instagram deben ver el chat como leído (best-effort, sin esperar).
  if (input.origin === "operator" && input.sentByUserId && input.status !== "failed") {
    void markConversationSeen(input.organizationId, input.conversationId);
  }
  const db = getDb();
  const inserted = await db
    .insert(schema.message)
    .values({
      id: newId("message"),
      organizationId: input.organizationId,
      conversationId: input.conversationId,
      waMessageId: input.waMessageId,
      direction: "out",
      type: input.type,
      text: input.text,
      status: input.status,
      error: input.error ?? null,
      aiGenerated: input.aiGenerated ?? false,
      sentByUserId: input.sentByUserId ?? null,
      origin: input.origin,
      mediaAssetId: input.mediaAssetId ?? null,
    })
      .onConflictDoNothing({
        target: [schema.message.organizationId, schema.message.waMessageId],
      })
        .returning();
      let message = inserted[0];
      if (!message && input.waMessageId) {
              // Insert saliente duplicado (mismo wa_message_id ya guardado en
              // ESTA organización): no tumbamos el turno del agente,
              // recuperamos la fila que ya existe. Filtrado por
              // organizationId: el mismo wa_message_id puede existir en OTRA
              // organización sin relación alguna con este envío.
              const existing = await db
                .select()
                .from(schema.message)
                .where(
                  and(
                    eq(schema.message.organizationId, input.organizationId),
                    eq(schema.message.waMessageId, input.waMessageId)
                  )
                )
                .limit(1);
              message = existing[0];
      }
      if (!message) throw new Error("No se pudo persistir el mensaje saliente");
  await db
    .update(schema.conversation)
    .set({ lastMessageAt: new Date(), lastOutboundAt: new Date(), updatedAt: new Date() })
    .where(eq(schema.conversation.id, input.conversationId));

  publish(input.organizationId, {
    type: "message.new",
    data: {
      conversationId: input.conversationId,
      message: serializeMessage(message, input.media ?? null),
    },
  });

  void dispatchEvent(input.organizationId, "message.sent", {
    conversationId: input.conversationId,
    message: {
      id: message.id,
      type: input.type,
      text: input.text,
      status: input.status,
      aiGenerated: input.aiGenerated ?? false,
      origin: input.origin,
    },
  });

  return message.id;
}

/** Envía un mensaje de texto libre por WhatsApp. */
export async function sendText(input: {
  conversationId: string;
  organizationId: string;
  text: string;
  aiGenerated?: boolean;
  /** Humano que escribe desde el CRM: se firma (si la org lo pide) y se asigna. */
  sentByUserId?: string | null;
  /** Sin firma aunque sea de la IA (modo staff: no habla "la vendedora"). */
  unsigned?: boolean;
}): Promise<SendResult> {
  const target = await prepareSend(input.conversationId, input.organizationId);
  const { credentials } = target;
  const outboundText = await withSignature(
    input.organizationId,
    input.unsigned
      ? null
      : input.aiGenerated
      ? { ai: true }
      : input.sentByUserId
        ? { userId: input.sentByUserId }
        : null,
    target.conversation.channel,
    input.text
  );

  const waMessageId = target.instagram
    ? await callInstagramSend(target, outboundText)
    : target.messenger
      ? await callMessengerSend(target, outboundText)
      : target.telegram
        ? await callTelegramSend(target, outboundText)
        : target.webchat
        ? callWebchatSend(outboundText)
        : target.email
        ? await callEmailSend(target, outboundText)
        : await callGraphSend(credentials!, {
          messaging_product: "whatsapp",
          ...target.destinatario,
          type: "text",
          text: { body: outboundText },
        });

  const messageId = await persistOutbound({
    organizationId: input.organizationId,
    conversationId: input.conversationId,
    waMessageId,
    type: "text",
    text: input.text,
    // Un canal sin acuses de entrega confirma al aceptar; uno con acuses
    // avanza despues por webhook. Sin esta distincion el mensaje se queda
    // con el reloj puesto para siempre.
    status: capabilitiesFor(target.conversation.channel).deliveryReceipts
      ? "pending"
      : "sent",
    aiGenerated: input.aiGenerated,
    sentByUserId: input.sentByUserId ?? null,
    origin: input.aiGenerated ? "ai" : "operator",
  });

  // El primero que contesta se queda la conversación (como el auto-asignar de
  // Chatwoot): sin esto, "Mis conversaciones" nunca se llenaría solo.
  if (input.sentByUserId && !target.conversation.assignedUserId) {
    await getDb()
      .update(schema.conversation)
      .set({ assignedUserId: input.sentByUserId })
      .where(eq(schema.conversation.id, input.conversationId));
  }

  return { messageId };
}

/** El firmante del pie de foto: la IA cuando lo manda el agente, si no el operador humano (o nadie). */
function captionSigner(input: {
  sentByUserId?: string | null;
  aiGenerated?: boolean;
}): { userId: string } | { ai: true } | null {
  if (input.aiGenerated) return { ai: true };
  return input.sentByUserId ? { userId: input.sentByUserId } : null;
}

/**
 * El modelo escribe markdown estilo GitHub (`**negrita**`) porque así lo
 * entrenaron, pero ningún canal lo interpreta así: WhatsApp solo reconoce
 * `*negrita*` (un asterisco) y los demás canales (Telegram, Instagram,
 * Messenger) no interpretan ningún marcado sin `parse_mode` — el cliente veía
 * literalmente los asteriscos dobles en la ficha del catálogo. Se normaliza
 * ANTES de firmar: en WhatsApp a `*negrita*`, en el resto se quita el marcado
 * y queda texto plano.
 */
export function normalizeMarkdownForChannel(text: string, channel: string): string {
  const unbolded = text.replace(/\*\*(.+?)\*\*/g, "$1").replace(/__(.+?)__/g, "$1");
  if (channel !== "whatsapp") return unbolded;
  // WhatsApp: solo re-aplicar negrita a lo que el modelo marcó con **, nunca
  // tocar un asterisco simple que ya viniera del texto original.
  return text.replace(/\*\*(.+?)\*\*/g, "*$1*").replace(/__(.+?)__/g, "*$1*");
}

/**
 * "*Ana:* hola" — el nombre de quien escribe en negrita y dos puntos. Solo
 * WhatsApp entiende `*negrita*`; en los demás canales va en texto plano. El
 * CRM guarda el mensaje SIN el prefijo (se muestra con el nombre aparte).
 * `sender`: un agente humano, la IA (firma con el nombre del agente de IA) o
 * nadie. Cada una se apaga por separado en Ajustes → Equipo.
 */
async function withSignature(
  organizationId: string,
  sender: { userId: string } | { ai: true } | null,
  channel: string,
  text: string
): Promise<string> {
  text = normalizeMarkdownForChannel(text, channel);
  if (!sender) return text;
  const db = getDb();
  const org = await db
    .select({
      human: schema.organization.signHumanMessages,
      ai: schema.organization.signAiMessages,
    })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  let name: string | null = null;
  if ("userId" in sender) {
    if (!org[0]?.human) return text;
    const u = await db
      .select({ name: schema.user.name })
      .from(schema.user)
      .where(eq(schema.user.id, sender.userId))
      .limit(1);
    name = u[0]?.name ?? null;
  } else {
    if (!org[0]?.ai) return text;
    // Con varios agentes firma el del canal por el que sale el mensaje.
    name = (await getAgent(organizationId, { channel }))?.name ?? null;
  }
  if (!name?.trim()) return text;
  const label = channel === "whatsapp" ? `*${name}:*` : `${name}:`;
  return `${label} ${text}`.trim();
}

/**
 * 008 — Envía un adjunto de archivo (imagen/video/audio/documento).
 * El archivo queda ANTES en el volumen local (fuente durable de la preview);
 * si Graph falla tras eso, el mensaje se persiste `failed` (visible en el
 * hilo, nunca se pierde en silencio) y el SendError lleva `messageId`.
 */
export async function sendMediaMessage(input: {
  conversationId: string;
  organizationId: string;
  file: { data: Buffer; mimeType: string; fileName?: string };
  caption?: string;
  /** Humano que lo manda desde el CRM (firma el pie de foto en WhatsApp). */
  sentByUserId?: string | null;
  /** true cuando lo manda el agente de IA (KB/catálogo), no un operador. */
  aiGenerated?: boolean;
}): Promise<SendResult> {
  // Validación previa (FR-007): tipo y tamaño antes de tocar disco o red.
  const kind = validateOutgoing(input.file.mimeType, input.file.data.byteLength);

  const target = await prepareSend(input.conversationId, input.organizationId);
  // Instagram/Messenger rechazan con «Upload failed» muchas imágenes tal cual
  // (capturas PNG, WebP…): se normalizan a JPEG antes de guardarlas y publicarlas.
  const file =
    kind === "image" && (target.instagram || target.messenger)
      ? await toMetaJpeg(input.file)
      : input.file;
  const { credentials } = target;
  const sendCaps = capabilitiesFor(target.conversation.channel);
  if (!sendCaps.outboundMedia) {
    throw new SendError(
      "meta_error",
      `Todavía no se pueden enviar adjuntos por ${sendCaps.label}; manda el texto`
    );
  }

  const db = getDb();
  const assetId = newId("mediaAsset");
  const storagePath = await saveMediaFile(
    input.organizationId,
    assetId,
    file.data
  );
  const assetRows = await db
    .insert(schema.mediaAsset)
    .values({
      id: assetId,
      organizationId: input.organizationId,
      kind,
      mimeType: file.mimeType,
      fileName: file.fileName ?? null,
      fileSize: file.data.byteLength,
      caption: input.caption ?? null,
      storagePath,
      fetchStatus: "available",
    })
    .returning();
  const asset = assetRows[0]!;

  // Instagram/Messenger: id del texto del pie de foto mandado aparte (ver abajo), para guardarlo y que su echo no se duplique.
  let captionTextId: string | null = null;
  let captionText = "";

  try {
    let waMessageId: string;

    if (target.telegram) {
      // La Bot API tiene un método por tipo: foto, video, nota de voz y
      // documento (PDF, Word, Excel…). Todo lo que no es imagen/video/audio
      // sale como documento.
      const tgKind: "photo" | "video" | "voice" | "document" =
        kind === "image"
          ? "photo"
          : kind === "video"
            ? "video"
            : kind === "audio"
              ? "voice"
              : "document";
      const signedCaption = await withSignature(
        input.organizationId,
        captionSigner(input),
        "telegram",
        input.caption ?? ""
      );
      const res = await sendTelegramMediaMessage({
        credentials: target.telegram,
        chatId: target.recipient,
        kind: tgKind,
        file,
        caption: signedCaption || undefined,
      });
      waMessageId = res.platformMessageId;
    } else if (target.webchat) {
      // Chat web: no hay plataforma que llamar; el archivo ya está en disco y el widget lo pide por la ruta pública.
      waMessageId = `wco_${newId("message")}`;
    } else if (target.instagram || target.messenger) {
      // Ni Instagram ni Messenger aceptan el binario subido directo: se
      // publica en la URL firmada de vida corta que ya usan las notas de voz.
      const { token } = signVoiceMediaToken(assetId);
      const mediaUrl = `${getEnv().APP_BASE_URL}/api/public/media/${assetId}?token=${token}`;
      const humanAgentTag = !isWindowOpen(target.conversation.lastInboundAt);
      // Todo lo que no es imagen/video/audio sale como adjunto `file` (PDF, Word…).
      const metaKind: "image" | "video" | "file" =
        kind === "image" ? "image" : kind === "video" ? "video" : "file";
      const res =
        kind === "audio"
          ? target.instagram
            ? await sendInstagramAudio({
                credentials: target.instagram,
                recipient: target.recipient,
                audioUrl: mediaUrl,
                humanAgentTag,
              })
            : await sendMessengerAudio({
                credentials: target.messenger!,
                recipient: target.recipient,
                audioUrl: mediaUrl,
                humanAgentTag,
              })
          : target.instagram
            ? await sendInstagramMedia({
                credentials: target.instagram,
                recipient: target.recipient,
                kind: metaKind,
                mediaUrl,
                humanAgentTag,
              })
            : await sendMessengerMedia({
                credentials: target.messenger!,
                recipient: target.recipient,
                kind: metaKind,
                mediaUrl,
                file,
                humanAgentTag,
              });
      waMessageId = res.platformMessageId;

      // El attachment del Send API no lleva pie de foto (y el audio no tiene
      // pie en absoluto): si hay caption, se manda como texto aparte justo
      // después. Un fallo aquí no tumba el envío del adjunto, que ya salió.
      const signedCaption = await withSignature(
        input.organizationId,
        captionSigner(input),
        target.instagram ? "instagram" : "messenger",
        kind === "audio" ? "" : (input.caption ?? "")
      );
      if (signedCaption) {
        try {
          captionTextId = target.instagram
            ? await callInstagramSend(target, signedCaption)
            : await callMessengerSend(target, signedCaption);
          captionText = input.caption ?? "";
        } catch (err) {
          console.warn(`[media] no se pudo mandar el pie de foto como texto aparte:`, err);
        }
      }
    } else {
      const waMediaId = await uploadGraphMedia(credentials!, file);
      await db
        .update(schema.mediaAsset)
        .set({ waMediaId, updatedAt: new Date() })
        .where(eq(schema.mediaAsset.id, assetId));

      const mediaPayload: Record<string, unknown> = { id: waMediaId };
      // Al pie de la foto/documento va la firma en negrita; el audio no tiene
      // pie, ahí no hay dónde ponerla. Lo guardado en el CRM queda sin firma.
      const signedCaption = await withSignature(
        input.organizationId,
        captionSigner(input),
        "whatsapp",
        input.caption ?? ""
      );
      if (signedCaption && kind !== "audio") mediaPayload.caption = signedCaption;
      if (kind === "document" && file.fileName) {
        mediaPayload.filename = file.fileName;
      }
      waMessageId = await callGraphSend(credentials!, {
        messaging_product: "whatsapp",
        ...target.destinatario,
        type: kind,
        [kind]: mediaPayload,
      });
    }

    const messageId = await persistOutbound({
      organizationId: input.organizationId,
      conversationId: input.conversationId,
      waMessageId,
      type: kind,
      text: null,
      // El chat web no avisa entrega: guardado = entregado a su widget.
      status: target.webchat ? "sent" : "pending",
      aiGenerated: input.aiGenerated,
      sentByUserId: input.sentByUserId ?? null,
      origin: input.aiGenerated ? "ai" : "operator",
      mediaAssetId: assetId,
      media: captionTextId ? { ...asset, caption: null } : asset,
    });
    if (captionTextId) {
      // El pie salió como mensaje de texto aparte: se guarda como tal (con el id que devolvió Meta) para que su echo no
      // aparezca como un segundo mensaje, y el adjunto queda sin pie para no mostrar la ficha dos veces.
      await db.update(schema.mediaAsset).set({ caption: null }).where(eq(schema.mediaAsset.id, assetId));
      await persistOutbound({
        organizationId: input.organizationId,
        conversationId: input.conversationId,
        waMessageId: captionTextId,
        type: "text",
        text: captionText,
        status: "sent",
        aiGenerated: input.aiGenerated,
        sentByUserId: input.sentByUserId ?? null,
        origin: input.aiGenerated ? "ai" : "operator",
      });
    }
    return { messageId };
  } catch (err) {
    let sendErr: SendError;
    if (err instanceof SendError) {
      sendErr = err;
    } else if (err instanceof MetaApiError && err.isAuthError) {
      // Mismo criterio que el texto: SOLO 401/código 190 (fix 2026-08-04).
      // Solo WhatsApp usa estas credenciales: un token vencido de Instagram o
      // Messenger no debe bloquear todos los envíos de WhatsApp.
      if (target.conversation.channel === "whatsapp") await markReconnectRequired(input.organizationId);
      sendErr = new SendError(
        "reconnect_required",
        `El token de ${sendCaps.label} expiró: reconecta el canal en Configuración`
      );
    } else {
      // Antes decía siempre «WhatsApp» y escondía el motivo real. Se registra
      // el rechazo de la plataforma y se nombra el canal verdadero.
      console.warn(
        `[media] falló el envío por ${sendCaps.label} (conversación ${input.conversationId}):`,
        describeMetaError(err)
      );
      const reason =
        err instanceof MetaApiError && err.message ? `: ${err.message}` : "";
      sendErr = new SendError(
        "upload_failed",
        `No se pudo enviar el adjunto por ${sendCaps.label}${reason}`
      );
    }
    // El contenido NO se pierde: mensaje failed con el asset ya en disco.
    sendErr.messageId = await persistOutbound({
      organizationId: input.organizationId,
      conversationId: input.conversationId,
      waMessageId: null,
      type: kind,
      text: null,
      status: "failed",
      error: sendErr.message,
      aiGenerated: input.aiGenerated,
      sentByUserId: input.sentByUserId ?? null,
      origin: input.aiGenerated ? "ai" : "operator",
      mediaAssetId: assetId,
      media: asset,
    });
    throw sendErr;
  }
}

/**
 * Voz — respuesta hablada del agente. Un caso aparte de `sendMediaMessage`
 * porque el audio de Instagram/Messenger tiene su propio método en el Send
 * API (`attachment.type: "audio"`, sin las variantes foto/video que sí
 * soporta `sendMediaMessage`). Publica el archivo en una URL firmada de vida
 * corta (`signVoiceMediaToken` + `/api/public/media/[assetId]`) que esas
 * plataformas pueden fetchear una sola vez — WhatsApp/Telegram, en cambio,
 * aceptan el binario subido directo y usan el camino normal.
 */
export async function sendVoiceReply(input: {
  conversationId: string;
  organizationId: string;
  file: { data: Buffer; mimeType: string; fileName?: string };
}): Promise<SendResult> {
  const target = await prepareSend(input.conversationId, input.organizationId);
  if (!target.instagram && !target.messenger) {
    return sendMediaMessage(input);
  }

  const db = getDb();
  const assetId = newId("mediaAsset");
  const storagePath = await saveMediaFile(
    input.organizationId,
    assetId,
    input.file.data
  );
  const assetRows = await db
    .insert(schema.mediaAsset)
    .values({
      id: assetId,
      organizationId: input.organizationId,
      kind: "audio",
      mimeType: input.file.mimeType,
      fileName: input.file.fileName ?? null,
      fileSize: input.file.data.byteLength,
      storagePath,
      fetchStatus: "available",
    })
    .returning();
  const asset = assetRows[0]!;

  const { token } = signVoiceMediaToken(assetId);
  const audioUrl = `${getEnv().APP_BASE_URL}/api/public/media/${assetId}?token=${token}`;
  const humanAgentTag = !isWindowOpen(target.conversation.lastInboundAt);

  try {
    const waMessageId = target.instagram
      ? await sendInstagramAudio({
          credentials: target.instagram,
          recipient: target.recipient,
          audioUrl,
          humanAgentTag,
        })
      : await sendMessengerAudio({
          credentials: target.messenger!,
          recipient: target.recipient,
          audioUrl,
          humanAgentTag,
        });

    const messageId = await persistOutbound({
      organizationId: input.organizationId,
      conversationId: input.conversationId,
      waMessageId: waMessageId.platformMessageId,
      type: "audio",
      text: null,
      status: "sent",
      aiGenerated: true,
      origin: "ai",
      mediaAssetId: assetId,
      media: asset,
    });
    return { messageId };
  } catch (err) {
    if (err instanceof MetaApiError) {
      if (err.isAuthError) {
        if (target.instagram) await markInstagramReconnectRequired(input.organizationId);
        else await markMessengerReconnectRequired(input.organizationId);
        throw new SendError(
          "reconnect_required",
          "El token del canal expiró: reconéctalo en Configuración"
        );
      }
      if (err.status === 0 || err.status >= 500 || err.status === 501) {
        throw new SendError(
          "meta_unavailable",
          err.status === 501 ? err.message : "La plataforma no está disponible ahora"
        );
      }
      throw new SendError("meta_error", err.message);
    }
    throw err;
  }
}

type LocationInput = {
  latitude: number;
  longitude: number;
  name?: string;
  address?: string;
};

type ContactInput = { name: string; phone: string };

/** 008 — Envía una ubicación o contactos (payload estructurado, sin archivo). */
export async function sendStructured(
  input: {
    conversationId: string;
    organizationId: string;
  } & (
    | { kind: "location"; location: LocationInput }
    | { kind: "contacts"; contacts: ContactInput[] }
  )
): Promise<SendResult> {
  const target = await prepareSend(
    input.conversationId,
    input.organizationId
  );
  // Ubicaciones y contactos son mensajes de WhatsApp: en los demás canales no
  // hay credenciales de WhatsApp que usar y Graph los rechazaría.
  if (!target.credentials) {
    throw new SendError(
      "meta_error",
      "Este canal no admite ubicaciones ni contactos; manda el texto"
    );
  }

  const payload =
    input.kind === "location"
      ? { type: "location", location: input.location }
      : {
          type: "contacts",
          contacts: input.contacts.map((c) => ({
            name: { formatted_name: c.name, first_name: c.name },
            phones: [{ phone: c.phone, type: "CELL" }],
          })),
        };

  const waMessageId = await callGraphSend(target.credentials, {
    messaging_product: "whatsapp",
    ...target.destinatario,
    ...payload,
  });

  const db = getDb();
  const assetRows = await db
    .insert(schema.mediaAsset)
    .values({
      id: newId("mediaAsset"),
      organizationId: input.organizationId,
      kind: input.kind,
      payload: input.kind === "location" ? input.location : input.contacts,
      fetchStatus: "available",
    })
    .returning();
  const asset = assetRows[0]!;

  const messageId = await persistOutbound({
    organizationId: input.organizationId,
    conversationId: input.conversationId,
    waMessageId,
    type: input.kind,
    text: null,
    status: "pending",
    origin: "operator",
    mediaAssetId: asset.id,
    media: asset,
  });
  return { messageId };
}

/** Llama a Graph /messages y traduce errores de Meta a SendError. */
export async function callGraphSend(
  credentials: Credentials,
  payload: unknown
): Promise<string> {
  try {
    const res = await graphRequest<{ messages?: { id: string }[] }>(
      `${credentials.phoneNumberId}/messages`,
      { method: "POST", token: credentials.token, body: payload }
    );
    const id = res.messages?.[0]?.id;
    if (!id) throw new SendError("meta_error", "Meta no devolvió ID de mensaje");
    return id;
  } catch (err) {
    if (err instanceof MetaApiError) {
      if (err.isAuthError) {
        await markReconnectRequired(credentials.organizationId);
        throw new SendError(
          "reconnect_required",
          "El token de WhatsApp expiró: reconecta el número en Configuración"
        );
      }
      if (err.status === 0 || err.status >= 500) {
        throw new SendError("meta_unavailable", "Meta no está disponible ahora");
      }
      throw new SendError("meta_error", err.message);
    }
    throw err;
  }
}


/**
 * 014 — Envío por el canal de Instagram. Traduce los fallos al mismo
 * vocabulario de SendError que ya usa WhatsApp, para que la bandeja no tenga
 * que aprender un idioma por plataforma.
 */
async function callInstagramSend(
  target: SendTarget,
  text: string
): Promise<string> {
  const creds = target.instagram!;

  const caps = capabilitiesFor("instagram");
  if (!textFits("instagram", text)) {
    throw new SendError(
      "meta_error",
      `${caps.label} no acepta mensajes de más de ${caps.maxTextBytes} bytes: acorta el texto`
    );
  }

  // Instagram no tiene plantillas: fuera de la ventana de 24 h la única vía
  // es la etiqueta de agente humano (hasta 7 días).
  const humanAgentTag = !isWindowOpen(target.conversation.lastInboundAt);

  try {
    const res = await sendInstagramText({
      credentials: creds,
      recipient: target.recipient,
      text,
      humanAgentTag,
    });
    return res.platformMessageId;
  } catch (err) {
    if (err instanceof MetaApiError) {
      if (err.isAuthError) {
        await markInstagramReconnectRequired(creds.organizationId);
        throw new SendError(
          "reconnect_required",
          "El token de Instagram expiró o fue revocado: reconecta la cuenta"
        );
      }
      if (err.status === 0 || err.status >= 500) {
        throw new SendError(
          "meta_unavailable",
          "Instagram no está disponible en este momento; intenta de nuevo"
        );
      }
      throw new SendError("meta_error", err.message);
    }
    throw err;
  }
}

/**
 * 017 — Envío por el canal de Messenger. Mismo vocabulario de SendError que
 * WhatsApp e Instagram: la bandeja no aprende un idioma por plataforma.
 */
async function callMessengerSend(
  target: SendTarget,
  text: string
): Promise<string> {
  const creds = target.messenger!;

  const caps = capabilitiesFor("messenger");
  if (!textFits("messenger", text)) {
    throw new SendError(
      "meta_error",
      `${caps.label} no acepta mensajes de más de ${caps.maxTextBytes} bytes: acorta el texto`
    );
  }

  // Messenger no tiene plantillas: fuera de la ventana de 24 h la única vía
  // es la etiqueta de agente humano (hasta 7 días).
  const humanAgentTag = !isWindowOpen(target.conversation.lastInboundAt);

  try {
    const res = await sendMessengerText({
      credentials: creds,
      recipient: target.recipient,
      text,
      humanAgentTag,
    });
    return res.platformMessageId;
  } catch (err) {
    if (err instanceof MetaApiError) {
      if (err.isAuthError) {
        await markMessengerReconnectRequired(creds.organizationId);
        throw new SendError(
          "reconnect_required",
          "El token de la página expiró o fue revocado: reconecta Messenger"
        );
      }
      if (err.status === 0 || err.status >= 500) {
        throw new SendError(
          "meta_unavailable",
          "Messenger no está disponible en este momento; intenta de nuevo"
        );
      }
      throw new SendError("meta_error", err.message);
    }
    throw err;
  }
}

/**
 * Envío por el canal de Telegram. Mismo vocabulario de SendError que los
 * demás canales — la bandeja no aprende un idioma por plataforma.
 */
async function callTelegramSend(target: SendTarget, text: string): Promise<string> {
  const creds = target.telegram!;

  const caps = capabilitiesFor("telegram");
  if (!textFits("telegram", text)) {
    throw new SendError(
      "meta_error",
      `${caps.label} no acepta mensajes de más de ${caps.maxTextBytes} bytes: acorta el texto`
    );
  }

  try {
    const res = await sendTelegramText({
      credentials: creds,
      chatId: target.recipient,
      text,
    });
    return res.platformMessageId;
  } catch (err) {
    if (err instanceof TelegramApiError) {
      if (err.isAuthError) {
        await markTelegramReconnectRequired(creds.organizationId);
        throw new SendError(
          "reconnect_required",
          "El token del bot expiró o fue revocado: reconéctalo en Configuración"
        );
      }
      throw new SendError("meta_error", err.message);
    }
    throw err;
  }
}

/**
 * Chat web: no hay a quién llamar. El mensaje se guarda (persistOutbound) y el widget lo trae en su
 * siguiente consulta; aquí solo se valida el tamaño y se da el identificador del mensaje.
 */
function callWebchatSend(text: string): string {
  if (!textFits("webchat", text)) {
    const caps = capabilitiesFor("webchat");
    throw new SendError(
      "meta_error",
      `${caps.label} no acepta mensajes de más de ${caps.maxTextBytes} bytes: acorta el texto`
    );
  }
  return `wco_${newId("message")}`;
}

/**
 * Envío por el canal de Correo (SMTP). Mismo vocabulario de SendError que los
 * demás canales: la bandeja no aprende un idioma por plataforma.
 */
async function callEmailSend(target: SendTarget, text: string): Promise<string> {
  const creds = target.email!;
  try {
    const res = await sendEmailText({
      credentials: creds,
      to: target.recipient,
      text,
      threadRef: target.conversation.channelThreadRef,
    });
    return res.platformMessageId;
  } catch (err) {
    if (err instanceof EmailError) {
      if (err.isAuthError) {
        await markEmailReconnectRequired(creds.organizationId, err.message);
        throw new SendError(
          "reconnect_required",
          "La casilla de correo rechazó la contraseña: reconéctala en Canales → Correo"
        );
      }
      throw new SendError("meta_error", err.message);
    }
    throw err;
  }
}
