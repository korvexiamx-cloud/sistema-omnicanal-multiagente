import { z } from "zod";
import { apiError, parseBody, withAuth, withCapability } from "@/lib/api";
import { logAudit } from "@/server/audit/log";
import { getBusinessType } from "@/server/business-type";
import { RAW_PROMPT_MAX_LENGTH } from "@/lib/agent-limits";
import { buildGiroSections } from "@/lib/giro-agent-templates";
import { composePromptSections } from "@/lib/prompt-sections";
import { createAgent, getAgentsOverview } from "@/server/agents/service";

export const dynamic = "force-dynamic";

/** Los agentes del negocio, cuántos permite el plan y qué agente atiende cada canal. */
export const GET = withAuth(async (session) => {
  return Response.json(await getAgentsOverview(session.organizationId));
});

/** `giroId` opcional: si viene, el agente nace con la base del GIRO DEL NEGOCIO (base general si no tiene); sin él nace en blanco. */
const createSchema = z.object({
  name: z.string().trim().min(1).max(60),
  giroId: z.string().trim().max(60).optional(),
});

/** Crea un agente extra (si el plan lo permite; lo autorizal operador desde el panel de administración). */
export const POST = withCapability("agent_catalog", async (session, req: Request) => {
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  let rawPrompt: string | null = null;
  // El giro lo fija el administrador del operador: lo que mande el navegador solo pide «con base»; la base es la del giro del negocio.
  if (body.data.giroId !== undefined) {
    rawPrompt = composePromptSections(buildGiroSections(await getBusinessType(session.organizationId)));
    if (rawPrompt.length > RAW_PROMPT_MAX_LENGTH) rawPrompt = null;
  }
  const r = await createAgent(session.organizationId, body.data.name, { rawPrompt });
  if (!r.ok) return apiError(r.code === "limit" ? 403 : 409, r.code === "limit" ? "agent_limit" : r.code, r.message);
  await logAudit({
    organizationId: session.organizationId,
    actor: { userId: session.userId },
    action: "agent.created",
    entityType: "agent_profile",
    entityId: r.id,
    metadata: { name: body.data.name },
  });
  return Response.json({ id: r.id }, { status: 201 });
});
