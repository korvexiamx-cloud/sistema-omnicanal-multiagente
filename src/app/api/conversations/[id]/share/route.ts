import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { getViewer } from "@/server/inbox/access";
import { getConversation } from "@/server/inbox/queries";
import { SendError } from "@/server/inbox/send";
import { ShareError, listShareOptions, shareAnswer, shareLocation, shareProfile } from "@/server/inbox/share";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const SEND_ERROR_STATUS: Record<SendError["code"], number> = {
  sandbox_violation: 403,
  contact_blocked: 409,
  not_connected: 409,
  reconnect_required: 409,
  window_closed: 409,
  meta_error: 422,
  meta_unavailable: 503,
  upload_failed: 502,
};

/** Lugares dados de alta y perfiles de equipo que se pueden mandar a este chat. */
export const GET = withCapability("messages", async (session) =>
  Response.json(await listShareOptions(session.organizationId))
);

const bodySchema = z.object({ type: z.enum(["location", "profile", "answer"]), id: z.string().min(1) });

export const POST = withCapability("messages", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const conv = await getConversation(session.organizationId, id, await getViewer(session));
  if (!conv) return apiError(404, "not_found", "Conversación no encontrada");
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const base = { organizationId: session.organizationId, conversationId: id, userId: session.userId };
  try {
    if (body.data.type === "location") await shareLocation({ ...base, locationId: body.data.id });
    else if (body.data.type === "answer") await shareAnswer({ ...base, entryId: body.data.id });
    else await shareProfile({ ...base, memberUserId: body.data.id });
    return Response.json({ sent: true }, { status: 201 });
  } catch (err) {
    if (err instanceof ShareError) return apiError(err.status, "invalid", err.message);
    if (err instanceof SendError) return apiError(SEND_ERROR_STATUS[err.code], err.code, err.message);
    throw err;
  }
});
