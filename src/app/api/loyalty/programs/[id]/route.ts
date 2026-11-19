import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { designSchema, normalizeDesign } from "@/lib/loyalty";
import { deleteProgram, updateProgram } from "@/server/loyalty/service";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  active: z.boolean().optional(),
  design: designSchema.optional(),
});

export const PATCH = withCapability("company_config", async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  const ok = await updateProgram(session.organizationId, id, {
    ...body.data,
    design: body.data.design ? normalizeDesign(body.data.design) : undefined,
  });
  if (!ok) return apiError(404, "not_found", "No existe ese programa");
  return Response.json({ ok: true });
});

export const DELETE = withCapability("company_config", async (session, _req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const ok = await deleteProgram(session.organizationId, id);
  if (!ok) return apiError(404, "not_found", "No existe ese programa");
  return Response.json({ ok: true });
});
