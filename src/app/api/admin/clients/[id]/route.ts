import { z } from "zod";
import { apiError, parseBody, withSuperAdmin } from "@/lib/api";
import { deleteClientOrganization, updateClientBilling, updateClientMaxAgents, updateClientMaxLocations, updateClientMaxUsers } from "@/server/admin/clients";
import { logAudit } from "@/server/audit/log";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  planAmountCents: z.number().int().min(0).nullable(),
  planCurrency: z.string().trim().min(1).max(10).nullable(),
  billingCycle: z.enum(["semanal", "mensual", "anual", "dias", "vitalicio"]).nullable(),
  nextPaymentDueAt: z.string().trim().min(1).nullable(),
  billingNotes: z.string().trim().max(2000).nullable(),
  // Plan del catálogo; null/ausente = precio personalizado.
  planCatalogItemId: z.string().trim().min(1).nullable().optional(),
  // Tope de cuentas de equipo; null/ausente = sin límite.
  maxUsers: z.number().int().min(1).nullable().optional(),
  // Tope de sucursales; null/ausente = sin límite.
  maxLocations: z.number().int().min(1).nullable().optional(),
  // Agentes de IA que puede tener (el principal cuenta). Mínimo 1; ausente = no se toca.
  maxAgents: z.number().int().min(1).max(50).optional(),
});

/** Cómo y cuánto le cobral operador a este cliente, y los topes de cuentas de equipo y sucursales — no toca si puede entrar o no. */
export const PATCH = withSuperAdmin(async (admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  const result = await updateClientBilling(id, body.data);
  if (!result.ok) return apiError(422, "invalid_plan", result.message);
  if (body.data.maxUsers !== undefined) {
    await updateClientMaxUsers(id, body.data.maxUsers);
  }
  if (body.data.maxLocations !== undefined) {
    await updateClientMaxLocations(id, body.data.maxLocations);
  }
  if (body.data.maxAgents !== undefined) {
    await updateClientMaxAgents(id, body.data.maxAgents);
  }
  await logAudit({
    organizationId: id,
    actor: { userId: admin.userId, email: admin.email },
    action: "admin.billing.patch",
    entityType: "organization",
    entityId: id,
  });
  return Response.json({ ok: true });
});

const deleteSchema = z.object({ confirmName: z.string().trim().min(1).max(200) });

/** Elimina a un cliente SUSPENDIDO con todo lo suyo. Pide el nombre exacto del negocio; no se puede deshacer. */
export const DELETE = withSuperAdmin(async (admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, deleteSchema);
  if (!body.ok) return body.response;

  const result = await deleteClientOrganization(id, body.data.confirmName);
  if (!result.ok) return apiError(result.code === "not_found" ? 404 : 409, result.code, result.message);
  console.warn(`[admin] ${admin.email} eliminó al cliente ${id}`);
  return Response.json({ ok: true, usersDeleted: result.usersDeleted });
});
