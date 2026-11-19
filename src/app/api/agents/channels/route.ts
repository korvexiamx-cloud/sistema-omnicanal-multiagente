import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { logAudit } from "@/server/audit/log";
import { assignChannel } from "@/server/agents/service";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ channel: z.string().min(1).max(40), agentId: z.string().min(1).nullable() });

/** Pone un agente a un canal (un canal tiene UN agente; un agente puede estar en varios canales). */
export const PUT = withCapability("agent_catalog", async (session, req: Request) => {
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const r = await assignChannel(session.organizationId, body.data.channel, body.data.agentId);
  if (!r.ok) return apiError(r.code === "not_found" ? 404 : 422, r.code, r.message);
  await logAudit({
    organizationId: session.organizationId,
    actor: { userId: session.userId },
    action: "agent.channel_assigned",
    entityType: "agent_profile",
    entityId: body.data.agentId,
    metadata: { channel: body.data.channel },
  });
  return Response.json({ ok: true });
});
