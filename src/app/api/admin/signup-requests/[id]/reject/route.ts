import { z } from "zod";
import { apiError, parseBody, withSuperAdmin } from "@/lib/api";
import { rejectSignupRequest } from "@/server/signup/service";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({ reason: z.string().trim().max(500).nullable().default(null) });

/** Rechaza la solicitud (no se crea ninguna cuenta; un enlace ya emitido deja de servir). */
export const POST = withSuperAdmin(async (admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const res = await rejectSignupRequest(id, admin.email, body.data.reason ?? null);
  if (!res.ok) return apiError(409, "not_reviewable", "Esta solicitud ya no se puede rechazar");
  return Response.json({ ok: true });
});
