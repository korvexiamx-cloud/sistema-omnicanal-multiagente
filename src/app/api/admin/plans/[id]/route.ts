import { z } from "zod";
import { apiError, parseBody, withSuperAdmin } from "@/lib/api";
import { deleteBillingPlan, getAdminOrganizationId, updateBillingPlan } from "@/server/admin/clients";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const planSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).nullable(),
  priceCents: z.number().int().min(0),
  currency: z.string().trim().min(1).max(10),
  billingCycle: z.enum(["semanal", "mensual", "anual", "dias", "vitalicio"]).nullable(),
  durationDays: z.number().int().min(1).max(3650).nullable(),
  maxUsers: z.number().int().min(1).nullable(),
  maxLocations: z.number().int().min(1).nullable(),
  maxAgents: z.number().int().min(1).max(50).optional(),
});

export const PATCH = withSuperAdmin(async (admin, req: Request, ctx: Params) => {
  const orgId = await getAdminOrganizationId(admin.userId);
  if (!orgId) return apiError(403, "forbidden", "El súper-admin no pertenece a ninguna organización");
  const { id } = await ctx.params;
  const body = await parseBody(req, planSchema);
  if (!body.ok) return body.response;
  const ok = await updateBillingPlan(orgId, id, {
    ...body.data,
    currency: body.data.currency.toUpperCase(),
  });
  if (!ok) return apiError(404, "not_found", "Ese plan no existe");
  return Response.json({ ok: true });
});

export const DELETE = withSuperAdmin(async (admin, _req: Request, ctx: Params) => {
  const orgId = await getAdminOrganizationId(admin.userId);
  if (!orgId) return apiError(403, "forbidden", "El súper-admin no pertenece a ninguna organización");
  const { id } = await ctx.params;
  const ok = await deleteBillingPlan(orgId, id);
  if (!ok) return apiError(404, "not_found", "Ese plan no existe");
  return Response.json({ ok: true });
});
