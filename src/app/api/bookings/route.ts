import { z } from "zod";
import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { listBookings } from "@/server/agenda/queries";
import { createBlock, createSessionBooking, createWholeDayBlocks } from "@/server/agenda/service";
import { bookingErrorResponse, bookingPayload } from "@/server/agenda/http";
import { canManageProfessional } from "@/server/agenda/access";
import { getSettings } from "@/server/agenda/settings";
import { zonedWallClockToUtc } from "@/lib/time/slots";
import { isManager } from "@/lib/roles";
import { findOrCreateWalkInContact, WalkInPhoneError } from "@/server/agenda/walk-in";
import { can } from "@/server/roles/service";
import { pagosEnabled } from "@/server/payments/flag";
import { getBranding } from "@/server/branding";

export const dynamic = "force-dynamic";

export const GET = withPage("bookings", async (session) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const [bookings, settings, canSale, branding] = await Promise.all([
    listBookings(session.organizationId),
    getSettings(session.organizationId),
    can(session, "payments"),
    getBranding(session.organizationId),
  ]);
  return Response.json({
    bookings,
    // Seguimiento de citas por resolver: todo opcional y apagado por defecto (Ajustes → Agenda).
    flags: {
      closeFlow: settings.closeFlowEnabled,
      pendingHighlight: settings.pendingHighlightEnabled,
      // Registrar el cobro pide el permiso «Cobrar / pagos» y Pagos encendido; sin eso solo se ofrece pasar a CLIENTE.
      canRegisterSale: canSale && pagosEnabled(),
      currency: branding.currency,
    },
  });
});

/** Bloquear a UNA persona lo puede hacer ella misma; un lugar o todo el negocio, solo propietario/administrador. */
async function canBlock(
  session: Parameters<typeof canManageProfessional>[0],
  target: { professionalId?: string | null; locationId?: string | null }
) {
  if (isManager(session.role)) return true;
  // Con lugar, el bloqueo es del LUGAR (el `professionalId` que venga se ignora al crearlo): solo un administrador.
  if (target.locationId) return false;
  return target.professionalId ? canManageProfessional(session, target.professionalId) : false;
}

const postSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("session"),
    /** Contacto existente; o `newContact` para agendar a quien aún no existe en el CRM. */
    contactId: z.string().min(1).nullish(),
    newContact: z
      .object({
        name: z.string().trim().min(1).max(120),
        /** Opcional: quien no tiene redes ni WhatsApp se agenda solo con el nombre. */
        phone: z.string().trim().max(40).nullish(),
      })
      .nullish(),
    conversationId: z.string().min(1).nullish(),
    startUtc: z.string().datetime({ offset: true }).optional(),
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    serviceId: z.string().min(1).nullish(),
    professionalId: z.string().min(1).nullish(),
    /** Reservar un LUGAR (salón, sala…) en vez de a una persona. */
    locationId: z.string().min(1).nullish(),
    /** Duración de la reserva del lugar, en minutos. */
    durationMinutes: z.number().int().min(15).max(720).nullish(),
    /** Personas que van en la cita (quien agenda cuenta como 1) y sus nombres. */
    partySize: z.number().int().min(1).max(50).nullish(),
    companions: z.string().trim().max(500).nullish(),
    notes: z.string().nullish(),
  }),
  z.object({
    kind: z.literal("block"),
    startUtc: z.string().datetime({ offset: true }).optional(),
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    /** Obligatoria salvo en `allDay` (que ocupa los días completos). Hasta 24 h. */
    durationMinutes: z.number().int().min(5).max(1440).optional(),
    /** Días completos: de `day` a `endDay` (inclusive, un bloqueo por día; hasta un año). */
    allDay: z.boolean().optional(),
    endDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    /** Cierra solo este lugar; sin él (ni persona), bloquea a todo el negocio. */
    locationId: z.string().min(1).nullish(),
    /** Bloquea solo a esta persona (vacaciones, día libre, una junta). */
    professionalId: z.string().min(1).nullish(),
    notes: z.string().nullish(),
  }),
]);

/**
 * 015 — El operador agenda o bloquea.
 *
 * Responde **201**, igual que la superficie del bot: el código de creación es
 * contrato, no un detalle.
 *
 * A diferencia del agente, el operador NO pasa por `offered_slot`: elige de la
 * disponibilidad que está viendo en pantalla. La re-validación y el candado
 * anti doble-booking sí aplican igual.
 */
export const POST = withCapability("agenda_edit", async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;

  // Un bloqueo de días completos no lleva hora: va de `day` a `endDay`.
  if (body.data.kind === "block" && body.data.allDay) {
    if (!(await canBlock(session, body.data))) {
      return apiError(403, "forbidden", "Solo el propietario o un administrador puede bloquear horario");
    }
    if (!body.data.day) return apiError(422, "invalid_body", "Falta el día");
    try {
      const r = await createWholeDayBlocks({
        organizationId: session.organizationId,
        fromDay: body.data.day,
        toDay: body.data.endDay ?? body.data.day,
        notes: body.data.notes ?? null,
        locationId: body.data.locationId ?? null,
        professionalId: body.data.locationId ? null : body.data.professionalId ?? null,
      });
      return Response.json({ blocks: r }, { status: 201 });
    } catch (err) {
      return bookingErrorResponse(err);
    }
  }
  if (body.data.kind === "block" && !body.data.durationMinutes) {
    return apiError(422, "invalid_body", "Falta la duración del bloqueo");
  }

  // El calendario manda día + hora de pared; se traduce con la zona del negocio.
  let startUtc = body.data.startUtc;
  if (!startUtc && body.data.day && body.data.time) {
    const settings = await getSettings(session.organizationId);
    startUtc = zonedWallClockToUtc(body.data.day, body.data.time, settings.timezone)?.toISOString();
  }
  if (!startUtc) return apiError(422, "invalid_body", "Falta startUtc o day + time");

  // Un bloqueo de todo el negocio o de un lugar: solo propietario o administrador; el de una persona, ella misma.
  if (body.data.kind === "block" && !(await canBlock(session, body.data))) {
    return apiError(403, "forbidden", "Solo el propietario o un administrador puede bloquear horario");
  }
  if (
    body.data.kind === "session" &&
    !body.data.locationId &&
    !(await canManageProfessional(session, body.data.professionalId ?? null))
  ) {
    return apiError(403, "forbidden", "Solo puedes agendar en tu propia agenda");
  }

  try {
    if (body.data.kind === "block") {
      const block = await createBlock({
        organizationId: session.organizationId,
        startUtc,
        durationMinutes: body.data.durationMinutes!,
        locationId: body.data.locationId ?? null,
        professionalId: body.data.locationId ? null : body.data.professionalId ?? null,
        notes: body.data.notes ?? null,
      });
      return Response.json({ booking: { id: block.id } }, { status: 201 });
    }

    let contactId = body.data.contactId ?? null;
    if (!contactId && body.data.newContact) {
      contactId = await findOrCreateWalkInContact({
        organizationId: session.organizationId,
        actorUserId: session.userId,
        name: body.data.newContact.name,
        phone: body.data.newContact.phone ?? null,
      });
    }
    if (!contactId) return apiError(422, "invalid_body", "Falta el contacto: elige uno o captura su nombre");

    const result = await createSessionBooking({
      organizationId: session.organizationId,
      contactId,
      conversationId: body.data.conversationId ?? null,
      startUtc,
      serviceId: body.data.serviceId ?? null,
      professionalId: body.data.locationId ? null : body.data.professionalId ?? null,
      locationId: body.data.locationId ?? null,
      durationMinutes: body.data.durationMinutes ?? null,
      partySize: body.data.partySize ?? null,
      companions: body.data.companions ?? null,
      notes: body.data.notes ?? null,
      source: "manual",
      requireOffer: false,
    });
    return Response.json(
      { booking: { id: result.booking.id }, ...bookingPayload(result) },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof WalkInPhoneError) return apiError(422, "invalid_phone", err.message);
    return bookingErrorResponse(err);
  }
});
