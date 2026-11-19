import { z } from "zod";
import { parseBody, withSuperAdmin } from "@/lib/api";
import { markClientPaid } from "@/server/admin/clients";
import { logAudit } from "@/server/audit/log";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  nextPaymentDueAt: z.string().trim().min(1).nullable(),
  /** Forma de pago, para el comprobante: transferencia, efectivo, tarjeta… */
  method: z.string().trim().max(40).nullish(),
  notes: z.string().trim().max(200).nullish(),
  /** Llave de idempotencia (p. ej. la referencia de Stripe): repetirla devuelve el mismo folio sin registrar otro pago. */
  idempotencyKey: z.string().trim().max(200).nullish(),
});

/** Registra un pago recibido — no reactiva sola una organización suspendida. */
export const POST = withSuperAdmin(async (admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;

  const { folio, duplicate } = await markClientPaid(id, body.data.nextPaymentDueAt, {
    method: body.data.method,
    notes: body.data.notes,
    idempotencyKey: body.data.idempotencyKey,
  });
  await logAudit({
    organizationId: id,
    actor: { userId: admin.userId, email: admin.email },
    action: "admin.marked_paid.post",
    entityType: "organization",
    entityId: id,
  });
  return Response.json({ ok: true, folio, duplicate });
});
