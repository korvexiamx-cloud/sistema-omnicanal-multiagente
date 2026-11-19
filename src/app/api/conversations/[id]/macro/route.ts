import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { runMacro } from "@/server/automations/engine";
import { getViewer } from "@/server/inbox/access";
import { getConversation } from "@/server/inbox/queries";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({ macroId: z.string().min(1).max(80) });

/**
 * Lanza una macro sobre este chat, a nombre de quien la pulsa (firma y asignación como si lo hubiera escrito a mano).
 * Los pasos corren en orden y el primero que falla detiene la macro: la respuesta trae el resultado de cada uno.
 */
export const POST = withCapability("messages", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const conv = await getConversation(session.organizationId, id, await getViewer(session));
  if (!conv) return apiError(404, "not_found", "Conversación no encontrada");
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const r = await runMacro({
    organizationId: session.organizationId,
    macroId: body.data.macroId,
    conversationId: id,
    userId: session.userId,
  });
  if (!r.ok) return apiError(r.status, "macro_failed", r.message);
  return Response.json({ runId: r.runId, status: r.status, error: r.error, log: r.log }, { status: r.status === "failed" ? 422 : 200 });
});
