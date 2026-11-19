import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { flowInputSchema } from "@/lib/automation-flows";
import { createFlow, listFlows } from "@/server/automations/store";

export const dynamic = "force-dynamic";

export const GET = withPage("settings-automations", async (session) =>
  Response.json({ flows: await listFlows(session.organizationId) })
);

/** Un flujo nuevo nace APAGADO: nada corre hasta que se enciende (y solo si está completo). */
export const POST = withCapability("channels", async (session, req: Request) => {
  const body = await parseBody(req, flowInputSchema);
  if (!body.ok) return body.response;
  const r = await createFlow(session.organizationId, session.userId, body.data);
  if (!r.ok) return apiError(r.status, "invalid", r.message);
  return Response.json({ flow: r.value }, { status: 201 });
});
