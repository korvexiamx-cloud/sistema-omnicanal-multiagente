import { parseBody, withCapability, withPage } from "@/lib/api";
import { templateInputSchema } from "@/lib/report-forms";
import { getAccess } from "@/server/roles/service";
import { createTemplate, listTemplates } from "@/server/reports/forms";

export const dynamic = "force-dynamic";

/** Formatos del negocio. Quien solo llena informes ve los activos; quien los diseña, todos. */
export const GET = withPage("informes", async (session) => {
  const canDesign = (await getAccess(session)).capabilities.has("reports_templates");
  return Response.json({ templates: await listTemplates(session.organizationId, { onlyActive: !canDesign }), canDesign });
});

export const POST = withCapability("reports_templates", async (session, req: Request) => {
  const body = await parseBody(req, templateInputSchema);
  if (!body.ok) return body.response;
  const template = await createTemplate(session.organizationId, session.userId, body.data);
  return Response.json({ template }, { status: 201 });
});
