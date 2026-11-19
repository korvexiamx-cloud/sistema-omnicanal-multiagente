import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { parseBody, withCapability } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import {
  cancelBooking,
  deleteBooking,
  markBookingStatus,
  rescheduleBooking,
  retryMeetingLink,
} from "@/server/agenda/service";
import { bookingErrorResponse } from "@/server/agenda/http";
import { noticeContactOfBookingChange } from "@/server/agenda/contact-notice";
import { canManageBooking } from "@/server/agenda/access";
import { apiError } from "@/lib/api";
import { getSettings } from "@/server/agenda/settings";
import { zonedWallClockToUtc } from "@/lib/time/slots";
import { MANUAL_PAYMENT_METHODS } from "@/lib/payments-summary";
import { registerSaleForBooking } from "@/server/agenda/close-booking";
import { pagosEnabled } from "@/server/payments/flag";
import { can } from "@/server/roles/service";
import { logAudit } from "@/server/audit/log";
import { bookingAuditInfo } from "@/server/audit/describe";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Lo que acompaña a un cambio hecho por una persona desde el CRM (cancelar o reprogramar). Todo es opcional:
 *  - `reason`: motivo INTERNO; se guarda en la cita y va en el aviso al equipo. El cliente no lo ve.
 *  - `clientMessage`: texto para el CLIENTE; se agrega al mensaje de cancelación / reagendamiento del negocio.
 *  - `notify`: avisar al contacto por su chat. Sin mandarlo NO se le avisa (la API de siempre no cambia); la pantalla del
 *    CRM lo manda encendido por defecto.
 */
const changeExtras = {
  reason: z.string().trim().max(500).nullish(),
  clientMessage: z.string().trim().max(500).nullish(),
  notify: z.boolean().optional(),
};

const patchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("reschedule"),
    startUtc: z.string().min(1).optional(),
    // Alternativa para el calendario: día y hora de pared en la zona del negocio.
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    /**
     * Pasar la cita a OTRA persona (misma hora si no se manda otra). Valen todas las reglas de una cita nueva con esa
     * persona: que dé ese servicio, esté dentro de su horario, libre (sin traslapes) y que haya silla.
     */
    professionalId: z.string().min(1).nullish(),
    ...changeExtras,
  }),
  z.object({ action: z.literal("cancel"), ...changeExtras }),
  z.object({
    action: z.literal("status"),
    status: z.enum(["realizada", "no_show"]),
    /** Al marcarla realizada: registrar la venta (cobro y/o pasar a CLIENTE). Opcional. */
    sale: z
      .object({
        amountCents: z.number().int().min(1).max(1_000_000_000_00).nullish(),
        method: z.enum(MANUAL_PAYMENT_METHODS).optional(),
        note: z.string().trim().max(500).nullish(),
        leadItemId: z.string().min(1).nullish(),
        markClient: z.boolean().optional(),
      })
      .strict()
      .optional(),
  }),
  z.object({ action: z.literal("retry_link") }),
]);

/**
 * 015 — Reprogramar, cancelar (idempotente), marcar el resultado o reintentar
 * el enlace que el proveedor no entregó.
 */
export const PATCH = withCapability("agenda_edit", async (session, req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  const allowed = await canManageBooking(session, id);
  if (allowed === null) return apiError(404, "not_found", "Cita no encontrada");
  if (!allowed) return apiError(403, "forbidden", "Solo puedes modificar tus propias citas");

  try {
    switch (body.data.action) {
      case "reschedule": {
        let startUtc = body.data.startUtc;
        if (!startUtc && body.data.day && body.data.time) {
          const settings = await getSettings(session.organizationId);
          startUtc = zonedWallClockToUtc(body.data.day, body.data.time, settings.timezone)?.toISOString();
        }
        // Solo cambiar de persona: la cita conserva su hora.
        if (!startUtc && body.data.professionalId) {
          const [row] = await getDb()
            .select({ scheduledAt: schema.booking.scheduledAt })
            .from(schema.booking)
            .where(scoped(schema.booking.organizationId, session.organizationId, eq(schema.booking.id, id)))
            .limit(1);
          startUtc = row?.scheduledAt.toISOString();
        }
        if (!startUtc) return apiError(422, "invalid_body", "Falta startUtc o day + time");
        const prev = await bookingAuditInfo(session.organizationId, id);
        const result = await rescheduleBooking({
          organizationId: session.organizationId,
          bookingId: id,
          startUtc,
          professionalId: body.data.professionalId ?? null,
          reason: body.data.reason ?? null,
        });
        const next = await bookingAuditInfo(session.organizationId, id);
        await logAudit({
          organizationId: session.organizationId,
          actor: { userId: session.userId },
          action: "booking.rescheduled",
          entityType: "contact",
          entityId: prev.contactId,
          metadata: {
            service: prev.service,
            from: prev.when,
            to: next.when,
            reason: body.data.reason ?? null,
            ...(body.data.professionalId ? { newProfessionalId: body.data.professionalId } : {}),
          },
        });
        const notice = body.data.notify
          ? await noticeContactOfBookingChange({
              organizationId: session.organizationId,
              booking: result.booking,
              kind: "reschedule",
              clientMessage: body.data.clientMessage ?? null,
              sentByUserId: session.userId,
            })
          : null;
        return Response.json({ ok: true, label: result.label, notice });
      }
      case "cancel": {
        const info = await bookingAuditInfo(session.organizationId, id);
        const before = await cancelBooking({
          organizationId: session.organizationId,
          bookingId: id,
          reason: body.data.reason ?? null,
        });
        await logAudit({
          organizationId: session.organizationId,
          actor: { userId: session.userId },
          action: "booking.cancelled",
          entityType: "contact",
          entityId: info.contactId,
          metadata: { service: info.service, when: info.when, reason: body.data.reason ?? null },
        });
        const notice = body.data.notify
          ? await noticeContactOfBookingChange({
              organizationId: session.organizationId,
              booking: before,
              kind: "cancel",
              clientMessage: body.data.clientMessage ?? null,
              sentByUserId: session.userId,
            })
          : null;
        return Response.json({ ok: true, notice });
      }
      case "status": {
        const sale = body.data.status === "realizada" ? body.data.sale : undefined;
        // El cobro es dinero: mismo permiso y misma bandera que los links y los pagos manuales. Se revisa ANTES de marcar,
        // para no dejar la cita marcada y el cobro sin permiso.
        if (sale?.amountCents && !((await can(session, "payments")) && pagosEnabled())) {
          return apiError(403, "forbidden", "No tienes permiso para registrar cobros");
        }
        await markBookingStatus({
          organizationId: session.organizationId,
          bookingId: id,
          status: body.data.status,
        });
        const info = await bookingAuditInfo(session.organizationId, id);
        await logAudit({
          organizationId: session.organizationId,
          actor: { userId: session.userId },
          action: body.data.status === "realizada" ? "booking.done" : "booking.no_show",
          entityType: "contact",
          entityId: info.contactId,
          metadata: { service: info.service, when: info.when },
        });
        if (sale && (sale.amountCents || sale.markClient)) {
          const result = await registerSaleForBooking({
            organizationId: session.organizationId,
            userId: session.userId,
            bookingId: id,
            sale,
          });
          return Response.json({ ok: true, sale: result });
        }
        return Response.json({ ok: true });
      }
      case "retry_link": {
        const result = await retryMeetingLink({
          organizationId: session.organizationId,
          bookingId: id,
        });
        return Response.json({
          ok: true,
          meetingLink: result.meetingLink,
          linkPending: result.linkPending,
        });
      }
    }
  } catch (err) {
    return bookingErrorResponse(err);
  }
});

/** 015 — Borra una cita ya cerrada (cancelada/realizada/no-show). */
export const DELETE = withCapability("agenda_edit", async (session, _req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  const allowed = await canManageBooking(session, id);
  if (allowed === null) return apiError(404, "not_found", "Cita no encontrada");
  if (!allowed) return apiError(403, "forbidden", "Solo puedes modificar tus propias citas");
  try {
    const info = await bookingAuditInfo(session.organizationId, id);
    await deleteBooking({ organizationId: session.organizationId, bookingId: id });
    await logAudit({
      organizationId: session.organizationId,
      actor: { userId: session.userId },
      action: "booking.deleted",
      entityType: "contact",
      entityId: info.contactId,
      metadata: { service: info.service, when: info.when },
    });
    return Response.json({ ok: true });
  } catch (err) {
    return bookingErrorResponse(err);
  }
});
