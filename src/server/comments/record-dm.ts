import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { FB_PREFIX, IG_PREFIX, getOrCreateContactByIdentity } from "@/server/inbox/identity";
import { getOrCreateConversation, serializeMessage } from "@/server/inbox/ingest";
import { publish } from "@/server/events/bus";
import type { CommentChannel } from "@/lib/comments";

/**
 * Deja el mensaje privado automático en la Bandeja: crea (o reutiliza) el
 * contacto y la conversación de esa persona y guarda el saliente. Así, cuando
 * responda, el agente y el equipo ven de dónde viene la charla.
 *
 * Se guarda con el id de mensaje que devolvió Meta: el "echo" que llega después
 * por el webhook se reconoce como propio y NO se toma por una respuesta manual
 * del dueño (que pausaría la IA).
 */
export async function recordAutoDmInInbox(input: {
  organizationId: string;
  channel: CommentChannel;
  recipientId: string;
  messageId: string;
  text: string;
  profileName: string | null;
}): Promise<void> {
  const db = getDb();
  const inboxChannel = input.channel === "facebook" ? "messenger" : "instagram";
  const prefix = input.channel === "facebook" ? FB_PREFIX : IG_PREFIX;

  const { contact } = await getOrCreateContactByIdentity(input.organizationId, {
    identity: `${prefix}${input.recipientId}`,
    channel: inboxChannel,
    phone: null,
    waUserId: null,
    profileName: input.profileName,
  });
  const conversation = await getOrCreateConversation(input.organizationId, contact.id, {
    channel: inboxChannel,
  });

  const now = new Date();
  const inserted = await db
    .insert(schema.message)
    .values({
      id: newId("message"),
      organizationId: input.organizationId,
      conversationId: conversation.id,
      waMessageId: input.messageId,
      direction: "out",
      type: "text",
      text: input.text,
      status: "sent",
      origin: "operator",
      waTimestamp: now,
    })
    .onConflictDoNothing({
      target: [schema.message.organizationId, schema.message.waMessageId],
    })
    .returning();
  const message = inserted[0];
  if (!message) return;

  await db
    .update(schema.conversation)
    .set({ lastMessageAt: now, lastOutboundAt: now, updatedAt: now })
    .where(and(eq(schema.conversation.id, conversation.id), eq(schema.conversation.organizationId, input.organizationId)));

  publish(input.organizationId, {
    type: "message.new",
    data: { conversationId: conversation.id, message: serializeMessage(message, null) },
  });
  publish(input.organizationId, {
    type: "conversation.updated",
    data: { conversation: { id: conversation.id } },
  });
}
