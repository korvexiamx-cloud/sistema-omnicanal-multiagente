import { graphRequest, MetaApiError } from "@/lib/meta/client";
import type { InstagramCredentials } from "@/server/instagram/credentials";
import type { MessengerCredentials } from "@/server/messenger/credentials";
import { IG_GRAPH_BASE, IG_GRAPH_VERSION } from "@/server/instagram/send";

/**
 * Respuesta privada de Meta: manda un mensaje al inbox de quien comentó,
 * usando el id del COMENTARIO como destinatario. Meta permite UN mensaje por
 * comentario y solo dentro de los 7 días siguientes.
 *
 * - Facebook: `POST /{page-id}/messages` con el token de la página.
 * - Instagram: `POST /{ig-user-id}/messages` en graph.instagram.com.
 */
type PrivateReplyResult = { recipientId: string; messageId: string };

export async function sendFacebookPrivateReply(
  creds: MessengerCredentials,
  commentId: string,
  text: string
): Promise<PrivateReplyResult> {
  if (!creds.pageId) throw new MetaApiError("La conexión de Facebook no tiene ID de página", { status: 400 });
  const res = await graphRequest<{ recipient_id?: string; message_id?: string }>(`${creds.pageId}/messages`, {
    method: "POST",
    token: creds.token,
    body: {
      recipient: { comment_id: commentId },
      message: { text },
      messaging_type: "RESPONSE",
    },
  });
  if (!res.recipient_id || !res.message_id) {
    throw new MetaApiError("Facebook no confirmó el mensaje privado", { status: 502 });
  }
  return { recipientId: res.recipient_id, messageId: res.message_id };
}

export async function sendInstagramPrivateReply(
  creds: InstagramCredentials,
  commentId: string,
  text: string
): Promise<PrivateReplyResult> {
  const res = await fetch(`${IG_GRAPH_BASE}/${IG_GRAPH_VERSION}/${creds.igUserId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${creds.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ recipient: { comment_id: commentId }, message: { text } }),
  });
  const data = (await res.json().catch(() => null)) as {
    recipient_id?: string;
    message_id?: string;
    error?: { message?: string };
  } | null;
  if (!res.ok || !data?.recipient_id || !data.message_id) {
    throw new MetaApiError(data?.error?.message ?? "Instagram no aceptó el mensaje privado", {
      status: res.status || 502,
    });
  }
  return { recipientId: data.recipient_id, messageId: data.message_id };
}
