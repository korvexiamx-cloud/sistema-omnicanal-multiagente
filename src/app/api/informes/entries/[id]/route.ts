import { z } from "zod";
import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { ENTRY_STATUSES } from "@/lib/report-forms";
import { deleteEntry, getEntry, updateEntry } from "@/server/reports/forms";
import { canTouchEntry, formErrorResponse } from "@/server/reports/http";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export const GET = withPage("informes", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const entry = await getEntry(session.organizationId, id);
  if (!entry) return apiError(404, "not_found", "Informe no encontrado");
  return Response.json({ entry, canEdit: await canTouchEntry(session, entry.authorUserId) });
});

const patchSchema = z.object({
  title: z.string().trim().max(160).nullable().optional(),
  contactId: z.string().min(1).nullable().optional(),
  values: z.record(z.string(), z.unknown()).optional(),
  status: z.enum(ENTRY_STATUSES).optional(),
});

export const PATCH = withCapability("reports_fill", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const current = await getEntry(session.organizationId, id);
  if (!current) return apiError(404, "not_found", "Informe no encontrado");
  if (!(await canTouchEntry(session, current.authorUserId))) {
    return apiError(403, "forbidden", "Solo quien lo elaboró (o quien administra los formatos) puede editarlo.");
  }
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  try {
    const entry = await updateEntry(session.organizationId, id, body.data);
    if (!entry) return apiError(404, "not_found", "Informe no encontrado");
    return Response.json({ entry });
  } catch (err) {
    const r = formErrorResponse(err);
    if (r) return r;
    throw err;
  }
});

export const DELETE = withCapability("reports_fill", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const current = await getEntry(session.organizationId, id);
  if (!current) return apiError(404, "not_found", "Informe no encontrado");
  if (!(await canTouchEntry(session, current.authorUserId))) {
    return apiError(403, "forbidden", "Solo quien lo elaboró (o quien administra los formatos) puede borrarlo.");
  }
  await deleteEntry(session.organizationId, id);
  return Response.json({ deleted: true });
});
