import { and, desc, eq, isNotNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { graphRequest } from "@/lib/meta/client";
import { FB_PREFIX, IG_PREFIX } from "@/server/inbox/identity";
import { getInstagramCredentialsByOrg } from "@/server/instagram/credentials";
import { sendInstagramSenderAction } from "@/server/instagram/send";
import { getMessengerCredentialsByOrg } from "@/server/messenger/credentials";
import { sendMessengerSenderAction } from "@/server/messenger/send";
import { getCredentialsByOrg } from "@/server/whatsapp/credentials";

/**
 * Indicador «escribiendo…» + acuse de lectura, por canal, directo con la Graph
 * API de Meta:
 *
 * - WhatsApp: `status: "read"` + `typing_indicator` sobre el último entrante.
 * - Messenger: `sender_action` `mark_seen` y `typing_on` en la página.
 * - Instagram: `sender_action` `mark_seen` y `typing_on` en la cuenta.
 *
 * Es best-effort por contrato: nunca lanza y un fallo de Meta no frena la
 * respuesta. El indicador dura ~20–25 s o hasta que llega el mensaje real.
 */
export type TypingResult = { ok: true } | { ok: false; reason: string };

export async function sendTypingIndicator(
  organizationId: string,
  conversationId: string
): Promise<TypingResult> {
  try {
    return await run(organizationId, conversationId);
  } catch (err) {
    console.warn(
      `[typing] no se pudo mostrar «escribiendo…» (${conversationId}):`,
      err instanceof Error ? err.message : err
    );
    return { ok: false, reason: "meta_error" };
  }
}

async function run(organizationId: string, conversationId: string): Promise<TypingResult> {
  const db = getDb();
  const rows = await db
    .select({ conversation: schema.conversation, waIdentity: schema.contact.waIdentity })
    .from(schema.conversation)
    .innerJoin(schema.contact, eq(schema.contact.id, schema.conversation.contactId))
    .where(
      and(
        eq(schema.conversation.organizationId, organizationId),
        eq(schema.conversation.id, conversationId)
      )
    )
    .limit(1);
  const row = rows[0];
  if (!row) return { ok: false, reason: "not_found" };
  const conv = row.conversation;

  // Sandbox: jamás toca la API real (guardrail del Laboratorio).
  if (conv.isTest) return { ok: false, reason: "sandbox" };
  // Handoff/IA pausada: un humano atiende — «escribiendo…» aquí sería mentirle
  // al cliente. Se omite sin tocar Meta.
  if (!conv.aiEnabled || conv.handoffAt) return { ok: false, reason: "ai_paused" };

  if (conv.channel === "messenger") {
    const creds = await getMessengerCredentialsByOrg(organizationId);
    if (!creds || creds.status !== "connected") return { ok: false, reason: "no_connection" };
    const recipient = row.waIdentity.startsWith(FB_PREFIX)
      ? row.waIdentity.slice(FB_PREFIX.length)
      : row.waIdentity;
    await sendMessengerSenderAction({ credentials: creds, recipient, action: "mark_seen" });
    await sendMessengerSenderAction({ credentials: creds, recipient, action: "typing_on" });
    return { ok: true };
  }

  if (conv.channel === "instagram") {
    const creds = await getInstagramCredentialsByOrg(organizationId);
    if (!creds || creds.status !== "connected") return { ok: false, reason: "no_connection" };
    const recipient = row.waIdentity.startsWith(IG_PREFIX)
      ? row.waIdentity.slice(IG_PREFIX.length)
      : row.waIdentity;
    await sendInstagramSenderAction({ credentials: creds, recipient, action: "mark_seen" });
    await sendInstagramSenderAction({ credentials: creds, recipient, action: "typing_on" });
    return { ok: true };
  }

  if (conv.channel !== "whatsapp") return { ok: false, reason: "unsupported_channel" };

  const msgs = await db
    .select({ waMessageId: schema.message.waMessageId })
    .from(schema.message)
    .where(
      and(
        eq(schema.message.organizationId, organizationId),
        eq(schema.message.conversationId, conv.id),
        eq(schema.message.direction, "in"),
        isNotNull(schema.message.waMessageId)
      )
    )
    .orderBy(desc(schema.message.createdAt))
    .limit(1);
  const wamid = msgs[0]?.waMessageId;
  if (!wamid) return { ok: false, reason: "no_inbound" };

  const creds = await getCredentialsByOrg(organizationId);
  if (!creds) return { ok: false, reason: "no_connection" };
  await graphRequest(`${creds.phoneNumberId}/messages`, {
    method: "POST",
    token: creds.token,
    body: {
      messaging_product: "whatsapp",
      status: "read",
      message_id: wamid,
      typing_indicator: { type: "text" },
    },
  });
  return { ok: true };
}

/**
 * Acuse de lectura («visto») por Messenger/Instagram cuando una PERSONA abre o
 * responde la conversación desde el CRM. Sin esto, Facebook/Instagram (y
 * Business Suite) siguen mostrando el mensaje del cliente como no leído porque
 * `sendTypingIndicator` solo corre cuando contesta el agente de IA.
 *
 * Solo `mark_seen` (nunca «escribiendo…»), sin la guarda de IA pausada: aquí
 * justo atiende un humano. Best-effort: nunca lanza. WhatsApp no entra (su
 * «leído» va atado al id del último entrante y ya lo cubre el pipeline).
 */
export async function markConversationSeen(
  organizationId: string,
  conversationId: string
): Promise<TypingResult> {
  try {
    const db = getDb();
    const rows = await db
      .select({ conversation: schema.conversation, waIdentity: schema.contact.waIdentity })
      .from(schema.conversation)
      .innerJoin(schema.contact, eq(schema.contact.id, schema.conversation.contactId))
      .where(
        and(
          eq(schema.conversation.organizationId, organizationId),
          eq(schema.conversation.id, conversationId)
        )
      )
      .limit(1);
    const row = rows[0];
    if (!row) return { ok: false, reason: "not_found" };
    const conv = row.conversation;
    if (conv.isTest) return { ok: false, reason: "sandbox" };

    if (conv.channel === "messenger") {
      const creds = await getMessengerCredentialsByOrg(organizationId);
      if (!creds || creds.status !== "connected") return { ok: false, reason: "no_connection" };
      const recipient = row.waIdentity.startsWith(FB_PREFIX)
        ? row.waIdentity.slice(FB_PREFIX.length)
        : row.waIdentity;
      await sendMessengerSenderAction({ credentials: creds, recipient, action: "mark_seen" });
      return { ok: true };
    }
    if (conv.channel === "instagram") {
      const creds = await getInstagramCredentialsByOrg(organizationId);
      if (!creds || creds.status !== "connected") return { ok: false, reason: "no_connection" };
      const recipient = row.waIdentity.startsWith(IG_PREFIX)
        ? row.waIdentity.slice(IG_PREFIX.length)
        : row.waIdentity;
      await sendInstagramSenderAction({ credentials: creds, recipient, action: "mark_seen" });
      return { ok: true };
    }
    return { ok: false, reason: "unsupported_channel" };
  } catch (err) {
    console.warn(
      `[typing] no se pudo marcar «visto» (${conversationId}):`,
      err instanceof Error ? err.message : err
    );
    return { ok: false, reason: "meta_error" };
  }
}
