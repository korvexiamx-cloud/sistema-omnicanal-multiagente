import { and, asc, desc, eq, gte, isNotNull, ne, or } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { ingestInboundMessage } from "@/server/inbox/ingest";
import { WEBCHAT_PREFIX, type WebchatMediaDto, type WebchatMessageDto } from "@/lib/webchat";

/**
 * Chat web — entrada y lectura de mensajes del visitante. El visitante se identifica con un
 * `visitorId` secreto que genera su navegador: quien lo conoce lee su conversación y nada más.
 */

/** Un mensaje del visitante entra por la ingesta de siempre (contacto, conversación, agente, SSE). */
export async function receiveVisitorMessage(input: {
  organizationId: string;
  visitorId: string;
  clientMessageId: string;
  name: string | null;
  text: string;
}): Promise<void> {
  await ingestInboundMessage({
    organizationId: input.organizationId,
    identity: {
      identity: `${WEBCHAT_PREFIX}${input.visitorId}`,
      channel: "webchat",
      phone: null,
      waUserId: null,
      profileName: input.name,
    },
    // La dedup real vive en (organization_id, wa_message_id): reintentar el mismo envío no duplica.
    waMessageId: `wc_${input.visitorId}_${input.clientMessageId}`,
    type: "text",
    text: input.text,
    timestamp: String(Math.floor(Date.now() / 1000)),
    threadRef: null,
  });
}

/** La conversación (no de prueba) más reciente del visitante, o null si nunca escribió. */
async function visitorConversationId(organizationId: string, visitorId: string): Promise<string | null> {
  const db = getDb();
  const contacts = await db
    .select({ id: schema.contact.id })
    .from(schema.contact)
    .where(
      and(
        eq(schema.contact.organizationId, organizationId),
        eq(schema.contact.channel, "webchat"),
        eq(schema.contact.waIdentity, `${WEBCHAT_PREFIX}${visitorId}`)
      )
    )
    .limit(1);
  const contact = contacts[0];
  if (!contact) return null;
  const conversations = await db
    .select({ id: schema.conversation.id })
    .from(schema.conversation)
    .where(
      and(
        eq(schema.conversation.organizationId, organizationId),
        eq(schema.conversation.contactId, contact.id),
        eq(schema.conversation.isTest, false)
      )
    )
    .orderBy(desc(schema.conversation.createdAt))
    .limit(1);
  return conversations[0]?.id ?? null;
}

const SHOWN_KINDS = new Set(["image", "video", "audio", "document"]);

/** Mensajes de la conversación del visitante, del más viejo al más nuevo (hasta 100). */
export async function listVisitorMessages(input: {
  organizationId: string;
  visitorId: string;
  siteKey: string;
  after: Date | null;
}): Promise<WebchatMessageDto[]> {
  const conversationId = await visitorConversationId(input.organizationId, input.visitorId);
  if (!conversationId) return [];

  // Texto de ambos lados, y los archivos que mandó el negocio (el visitante todavía no sube).
  const conds = [
    eq(schema.message.organizationId, input.organizationId),
    eq(schema.message.conversationId, conversationId),
    or(
      eq(schema.message.type, "text"),
      and(eq(schema.message.direction, "out"), isNotNull(schema.message.mediaAssetId))
    )!,
    ne(schema.message.status, "failed"),
  ];
  if (input.after) conds.push(gte(schema.message.createdAt, input.after));
  const rows = await getDb()
    .select({
      id: schema.message.id,
      direction: schema.message.direction,
      text: schema.message.text,
      createdAt: schema.message.createdAt,
      assetId: schema.mediaAsset.id,
      assetKind: schema.mediaAsset.kind,
      assetName: schema.mediaAsset.fileName,
      assetCaption: schema.mediaAsset.caption,
    })
    .from(schema.message)
    .leftJoin(schema.mediaAsset, eq(schema.message.mediaAssetId, schema.mediaAsset.id))
    .where(and(...conds))
    .orderBy(asc(schema.message.createdAt))
    .limit(100);

  const out: WebchatMessageDto[] = [];
  for (const r of rows) {
    let media: WebchatMediaDto | undefined;
    if (r.assetId && r.assetKind && SHOWN_KINDS.has(r.assetKind)) {
      media = {
        kind: r.assetKind as WebchatMediaDto["kind"],
        path: `/api/public/webchat/${input.siteKey}/media/${r.assetId}`,
        name: r.assetName,
      };
    }
    const text = ((media ? r.assetCaption : r.text) ?? "").trim();
    if (!media && !text) continue;
    out.push({
      id: r.id,
      from: r.direction === "in" ? "visitor" : "team",
      text,
      ...(media ? { media } : {}),
      at: r.createdAt.toISOString(),
    });
  }
  return out;
}

/**
 * El archivo `assetId` solo se entrega si es de un mensaje del NEGOCIO en la conversación de este
 * visitante (su llave secreta): un id adivinado de otro chat no sirve.
 */
export async function findVisitorMedia(input: {
  organizationId: string;
  visitorId: string;
  assetId: string;
}): Promise<{ kind: string; mimeType: string | null; fileName: string | null } | null> {
  const conversationId = await visitorConversationId(input.organizationId, input.visitorId);
  if (!conversationId) return null;
  const rows = await getDb()
    .select({
      kind: schema.mediaAsset.kind,
      mimeType: schema.mediaAsset.mimeType,
      fileName: schema.mediaAsset.fileName,
    })
    .from(schema.message)
    .innerJoin(schema.mediaAsset, eq(schema.message.mediaAssetId, schema.mediaAsset.id))
    .where(
      and(
        eq(schema.message.organizationId, input.organizationId),
        eq(schema.message.conversationId, conversationId),
        eq(schema.message.direction, "out"),
        eq(schema.mediaAsset.id, input.assetId),
        ne(schema.message.status, "failed")
      )
    )
    .limit(1);
  return rows[0] ?? null;
}
