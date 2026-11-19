import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { getViewer } from "@/server/inbox/access";
import { getConversation } from "@/server/inbox/queries";
import { reactToMessage } from "@/server/reactions/messages";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; messageId: string }> };

// `emoji: null` quita la reacción. Qué emojis valen lo decide el canal en `reactToMessage`.
const bodySchema = z.object({ emoji: z.string().min(1).max(16).nullable() });

/** El negocio reacciona (o quita su reacción) a un mensaje del cliente en Messenger o Instagram. */
export const POST = withCapability("messages", async (session, req: Request, ctx: Params) => {
  const { id, messageId } = await ctx.params;
  if (!(await getConversation(session.organizationId, id, await getViewer(session)))) {
    return apiError(404, "not_found", "Conversación no encontrada");
  }
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;

  const result = await reactToMessage({
    organizationId: session.organizationId,
    conversationId: id,
    messageId,
    emoji: body.data.emoji,
  });
  if (!result.ok) return apiError(result.status, "reaction_failed", result.message);
  return Response.json({ ok: true, emoji: result.emoji });
});
