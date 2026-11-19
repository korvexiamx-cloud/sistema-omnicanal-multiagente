import { and, asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { ManualPaymentMethod } from "@/lib/payments-summary";
import { moveLeadToStage } from "@/server/leads/stage-history";
import { createManualPayment } from "@/server/payments/manual";

/**
 * «Se realizó la cita»: además de marcarla realizada, registrar la venta. Es OPCIONAL (lo elige quien resuelve la cita en
 * su ventana) y son dos cosas independientes: apuntar el cobro (un pago manual del monto que se cobró) y pasar al
 * contacto a CLIENTE (la etapa ganada del pipeline, que es lo que cuenta como venta en los informes). Cada una es
 * best-effort sobre una cita que YA quedó marcada: si una falla se dice cuál, y la cita no se desmarca.
 */
type SaleInput = {
  /** Lo que se cobró, en centavos. Sin monto no se registra pago. */
  amountCents?: number | null;
  method?: ManualPaymentMethod;
  note?: string | null;
  /** Servicio del historial al que corresponde el pago (el de esta cita). */
  leadItemId?: string | null;
  /** Pasar al contacto a CLIENTE (etapa ganada). */
  markClient?: boolean;
};

type SaleResult = {
  paymentId: string | null;
  movedToClient: boolean;
  /** Lo que no se pudo registrar, en palabras paral operador (la cita sí quedó marcada). */
  errors: string[];
};

export async function registerSaleForBooking(input: {
  organizationId: string;
  userId: string;
  bookingId: string;
  sale: SaleInput;
}): Promise<SaleResult> {
  const result: SaleResult = { paymentId: null, movedToClient: false, errors: [] };
  const db = getDb();
  const booking = (
    await db
      .select({ contactId: schema.booking.contactId })
      .from(schema.booking)
      .where(scoped(schema.booking.organizationId, input.organizationId, eq(schema.booking.id, input.bookingId)))
      .limit(1)
  )[0];
  if (!booking?.contactId) {
    result.errors.push("La cita no tiene un contacto al que ligar la venta.");
    return result;
  }
  const contactId = booking.contactId;
  const { sale } = input;

  if (sale.amountCents && sale.amountCents > 0) {
    const res = await createManualPayment({
      organizationId: input.organizationId,
      userId: input.userId,
      contactId,
      amountCents: sale.amountCents,
      method: sale.method ?? "efectivo",
      note: sale.note ?? null,
      leadItemId: sale.leadItemId ?? null,
    });
    if (res.ok) result.paymentId = res.id;
    else result.errors.push("No se pudo registrar el cobro.");
  }

  if (sale.markClient) {
    try {
      const lead = (
        await db
          .select({ id: schema.lead.id, stageId: schema.lead.stageId })
          .from(schema.lead)
          .where(scoped(schema.lead.organizationId, input.organizationId, eq(schema.lead.contactId, contactId)))
          .limit(1)
      )[0];
      const won = (
        await db
          .select({ id: schema.pipelineStage.id })
          .from(schema.pipelineStage)
          .where(and(eq(schema.pipelineStage.organizationId, input.organizationId), eq(schema.pipelineStage.kind, "won")))
          .orderBy(asc(schema.pipelineStage.position))
          .limit(1)
      )[0];
      if (!lead || !won) result.errors.push("No se encontró el trato o la etapa CLIENTE para pasarlo.");
      else if (lead.stageId === won.id) result.movedToClient = true; // ya era cliente
      else {
        const moved = await moveLeadToStage({
          organizationId: input.organizationId,
          leadId: lead.id,
          toStageId: won.id,
          actorUserId: input.userId,
          source: "dueno",
        });
        if (moved.ok) result.movedToClient = true;
        else result.errors.push("No se pudo pasar al contacto a CLIENTE.");
      }
    } catch (err) {
      console.warn(`[citas] no se pudo pasar a CLIENTE: ${err}`);
      result.errors.push("No se pudo pasar al contacto a CLIENTE.");
    }
  }
  return result;
}
