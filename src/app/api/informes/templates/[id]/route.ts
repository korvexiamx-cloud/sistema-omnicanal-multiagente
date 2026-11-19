import { apiError, parseBody, withCapability } from "@/lib/api";
import { templateInputSchema } from "@/lib/report-forms";
import { deleteTemplate, updateTemplate } from "@/server/reports/forms";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export const PATCH = withCapability("reports_templates", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, templateInputSchema.partial());
  if (!body.ok) return body.response;
  const template = await updateTemplate(session.organizationId, id, body.data);
  if (!template) return apiError(404, "not_found", "Formato no encontrado");
  return Response.json({ template });
});

/** Los informes ya llenados se conservan: llevan su propia copia de los campos. */
export const DELETE = withCapability("reports_templates", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  if (!(await deleteTemplate(session.organizationId, id))) return apiError(404, "not_found", "Formato no encontrado");
  return Response.json({ deleted: true });
});
