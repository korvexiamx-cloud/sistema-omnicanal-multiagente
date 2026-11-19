import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { INVOICE_STATUSES } from "@/lib/invoice";
import { logAudit } from "@/server/audit/log";
import { invoiceInputSchema } from "@/server/invoices/input-schema";
import { deleteInvoice, setInvoiceResponsible, setInvoiceStatus, updateInvoice } from "@/server/invoices/service";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = withCapability("invoices", async (session, req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const body = await parseBody(
    req,
    z
      .object({
        status: z.enum(INVOICE_STATUSES).optional(),
        /** Miembro responsable; `null` lo quita. */
        responsibleUserId: z.string().max(64).nullable().optional(),
      })
      .refine((b) => b.status !== undefined || b.responsibleUserId !== undefined, { message: "No hay nada que actualizar" })
  );
  if (!body.ok) return body.response;
  let invoice = null;
  if (body.data.responsibleUserId !== undefined) {
    const r = await setInvoiceResponsible(session.organizationId, id, body.data.responsibleUserId);
    if (r === "invalid_member") return apiError(422, "invalid_member", "Esa persona no es del equipo");
    invoice = r;
  }
  if (body.data.status !== undefined) {
    invoice = await setInvoiceStatus(session.organizationId, id, body.data.status);
  }
  if (!invoice) return apiError(404, "not_found", "Documento no encontrado");
  return Response.json({ invoice });
});

/** Edición completa del documento (mismos campos que al emitirlo); conserva el folio. */
export const PUT = withCapability("invoices", async (session, req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, invoiceInputSchema);
  if (!body.ok) return body.response;
  const d = body.data;
  const invoice = await updateInvoice(session.organizationId, id, {
    ...d,
    status: d.status ?? "pendiente",
    clientTaxId: d.clientTaxId ?? "",
    clientEmail: d.clientEmail ?? "",
    clientPhone: d.clientPhone ?? "",
    clientAddress: d.clientAddress ?? "",
    discountCents: d.discountCents ?? 0,
    paymentMethod: d.paymentMethod ?? "",
    notes: d.notes ?? "",
    issueDate: new Date(d.issueDate),
    dueDate: d.dueDate ? new Date(d.dueDate) : null,
    ...(d.responsibleUserId !== undefined ? { responsibleUserId: d.responsibleUserId } : {}),
    paymentInfo: d.paymentInfo ?? null,
  });
  if (!invoice) return apiError(404, "not_found", "Documento no encontrado");
  await logAudit({
    organizationId: session.organizationId,
    actor: { userId: session.userId },
    action: "invoice.updated",
    entityType: "invoice",
    entityId: id,
  });
  return Response.json({ invoice });
});

export const DELETE = withCapability("invoices", async (session, _req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const ok = await deleteInvoice(session.organizationId, id);
  if (!ok) return apiError(404, "not_found", "Documento no encontrado");
  await logAudit({
    organizationId: session.organizationId,
    actor: { userId: session.userId },
    action: "invoice.deleted",
    entityType: "invoice",
    entityId: id,
  });
  return Response.json({ ok: true });
});
