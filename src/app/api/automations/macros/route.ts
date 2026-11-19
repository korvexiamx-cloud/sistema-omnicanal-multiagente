import { apiError, parseBody, withAuth, withCapability } from "@/lib/api";
import { macroInputSchema } from "@/lib/automation-flows";
import { createMacro, listMacros } from "@/server/automations/store";

export const dynamic = "force-dynamic";

/** Las macros del negocio: las ve quien escribe en la Bandeja (para lanzarlas) y quien las edita. */
export const GET = withAuth(async (session) => Response.json({ macros: await listMacros(session.organizationId) }));

export const POST = withCapability("channels", async (session, req: Request) => {
  const body = await parseBody(req, macroInputSchema);
  if (!body.ok) return body.response;
  const r = await createMacro(session.organizationId, session.userId, body.data);
  if (!r.ok) return apiError(r.status, "invalid", r.message);
  return Response.json({ macro: r.value }, { status: 201 });
});
