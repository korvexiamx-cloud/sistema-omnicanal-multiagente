import { and, asc, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { labelInTz } from "@/lib/time/slots";
import { normalizePlaceNumbers, placeFits } from "@/lib/shared-place";
import type { ConfirmationData } from "@/lib/booking-confirmation";
import { MAX_BLOCK_DAYS, wholeDaysBetween } from "@/lib/time/block-days";
import {
  CONNECTOR_META,
  connectorForBooking,
  isConnectorId,
  sandboxMeetingLink,
  type ConnectorId,
} from "@/lib/agenda-connectors";
import {
  computeAvailabilityFor,
  computeLocationAvailability,
  effectiveWeeklyHours,
  findSlot,
  findSlotForAny,
  findSlotForLocation,
  settingsForPro,
  sharedPlaceOf,
  type AvailableSlot,
} from "@/server/agenda/availability";
import { getSettings, type CalendarSettings } from "@/server/agenda/settings";
import {
  type AgendaLocation,
  type AgendaService,
  getProfessional,
  listLocations,
  listProfessionals,
  listServices,
  matchByName,
  professionalsForService,
} from "@/server/agenda/resources";
import {
  clearOffers,
  findOffered,
  getOffers,
  replaceOffers,
  type OfferedSlot,
} from "@/server/agenda/offers";
import { bindConnector } from "@/server/agenda/connectors";
import { formatDuration, rentalTotalCents } from "@/lib/rental";
import { shortMapUrl } from "@/lib/map-links";
import { upsertFicha } from "@/server/bot/ficha";
import { refreshForLocation, refreshForProfessional } from "@/server/agenda/gcal/import";
import { lockAndAssertFree, SlotOverlapError } from "@/server/agenda/slot-guard";
import { getFirstVisitPool, isFirstVisit } from "@/server/agenda/first-visit";
import { calendarUrlFor } from "@/lib/calendar-link";
import { getClientEmail } from "@/server/agenda/client-email";
import { canInviteClient, ensureMeetLink, mirrorCreate, mirrorDelete, mirrorUpdate } from "@/server/agenda/gcal/mirror";
import { moveLeadToStage } from "@/server/leads/stage-history";
import { isBookingTarget, nextOpenStage } from "@/lib/stage-advance";
import { recordBookingItem } from "@/server/leads/items";
import { refreshLeadPriorities } from "@/server/leads/priority-refresh";
import { publish } from "@/server/events/bus";
import { normalizeParty, partyAmount, partyMinutes } from "@/lib/agenda-party";
import { dispatchEvent } from "@/server/automations/webhook";
import { notifyBookingCancelled, notifyBookingCreated, notifyBookingMoved } from "@/server/notify/events";

/**
 * 015 — Ciclo de vida de la cita y las dos reglas INNEGOCIABLES:
 *
 *  1. Quien conduce la conversación (agente in-process o cerebro externo) solo
 *     puede reservar un instante que ya se ofreció a ESA conversación
 *     (`offered_slot`, comparación por epoch exacto).
 *  2. Al confirmar se re-valida el hueco y la base lo cierra con su índice
 *     único parcial; si se ocupó, se responde `slot_taken` con alternativas
 *     frescas y NO se crea nada. Nunca se confirma una reserva que no se creó.
 *
 * Y una regla de honestidad: la entrega de la reunión (el conector) corre
 * DESPUÉS de escribir la verdad del CRM y es best-effort. Si el proveedor está
 * caído, la cita se crea igual con el enlace pendiente — un tercero no puede
 * costarnos la conversión, ni hacernos prometer un enlace que no existe.
 */

type BookingErrorCode =
  | "slot_taken"
  | "slot_not_offered"
  | "already_booked"
  | "not_found"
  | "invalid";

export class BookingError extends Error {
  code: BookingErrorCode;
  /**
   * Horarios para re-ofrecer. En `slot_taken` son alternativas frescas YA
   * registradas como la nueva oferta de la conversación; en `slot_not_offered`
   * es lo que sí se había ofrecido.
   */
  slots: OfferedSlot[];
  /**
   * En `slot_taken`: la persona pedida ya no está libre a esa hora, pero OTRA que ofrece el mismo
   * servicio sí. Ese hueco ya va primero en `slots` (registrado como oferta con su profesional).
   */
  otherPerson?: { name: string; requestedName: string | null; label: string };
  /** En `already_booked`: la cita que el contacto ya tiene (fecha y hora legibles). */
  existingLabel?: string;

  constructor(
    code: BookingErrorCode,
    message: string,
    slots: OfferedSlot[] = [],
    otherPerson?: { name: string; requestedName: string | null; label: string }
  ) {
    super(message);
    this.name = "BookingError";
    this.code = code;
    this.slots = slots;
    this.otherPerson = otherPerson;
  }
}

type BookingRow = typeof schema.booking.$inferSelect;

export type BookingResult = {
  /** Si se reservó un LUGAR (salón, sala…): su nombre. */
  locationName?: string | null;
  /** Total estimado de la reserva del lugar (tarifa por hora × duración); null sin tarifa. */
  locationTotal?: { cents: number; currency: string } | null;
  /** Quién atiende, si la agenda tiene profesionales. */
  professionalName?: string | null;
  /** `user.id` de quien atiende (si es un miembro del equipo): base de la tarjeta del profesional. */
  professionalUserId?: string | null;
  booking: BookingRow;
  meetingLink: string | null;
  linkPending: boolean;
  label: string;
  /** Al reagendar: la cita pasó a otro profesional (el cliente pidió cambiar de persona). */
  professionalChanged?: boolean;
};

/** Cuántas alternativas se devuelven cuando el hueco se ocupó. */
const FRESH_ALTERNATIVES = 8;

export async function createSessionBooking(input: {
  organizationId: string;
  startUtc: string;
  source: "manual" | "ai";
  /** Obligatoria en el camino conversacional; de ella sale el contacto. */
  conversationId?: string | null;
  /** Camino manual del operador. */
  contactId?: string | null;
  notes?: string | null;
  /** Camino manual: servicio y/o profesional elegidos por el operador. */
  serviceId?: string | null;
  professionalId?: string | null;
  /** Camino manual: reservar un LUGAR (salón, sala…) en vez de a una persona. */
  locationId?: string | null;
  /** Duración en minutos de la reserva de un lugar (debe estar entre las que el lugar admite). */
  durationMinutes?: number | null;
  /** Personas que van en la cita (quien agenda cuenta como 1). Con oferta previa manda la de la oferta. */
  partySize?: number | null;
  /** Nombres de quienes van con él (texto libre). */
  companions?: string | null;
  /**
   * true ⇒ exige que el instante figure entre los ofrecidos a la conversación
   * (agente/bot). El operador elige de la disponibilidad que está viendo, así
   * que reserva sin oferta previa.
   */
  requireOffer: boolean;
  now?: Date;
}): Promise<BookingResult> {
  const db = getDb();
  const settings = await getSettings(input.organizationId);

  if (Number.isNaN(Date.parse(input.startUtc))) {
    throw new BookingError("invalid", "Instante inválido");
  }

  // Contexto de la conversación: contacto y si es del Laboratorio.
  let isTest = false;
  let contactId = input.contactId ?? null;
  let contactName = "";
  if (input.conversationId) {
    const rows = await db
      .select({
        contactId: schema.conversation.contactId,
        isTest: schema.conversation.isTest,
      })
      .from(schema.conversation)
      .where(
        scoped(
          schema.conversation.organizationId,
          input.organizationId,
          eq(schema.conversation.id, input.conversationId)
        )
      )
      .limit(1);
    const conv = rows[0];
    if (!conv) throw new BookingError("not_found", "Conversación no encontrada");
    isTest = conv.isTest;
    contactId = contactId ?? conv.contactId;
  }

  if (!contactId) {
    throw new BookingError("invalid", "La cita necesita un contacto");
  }
  const knownName = await findContactName(input.organizationId, contactId);
  // Un contactId que llega de fuera (operador, bot) tiene que ser de ESTA organización.
  if (knownName === null && input.contactId) {
    throw new BookingError("not_found", "Contacto no encontrado");
  }
  contactName = knownName ?? "";

  // Lo que se va a hacer y con quién: del operador (manual) o de lo que se
  // OFRECIÓ al cliente (agente). Del servicio sale la duración.
  const services = await listServices(input.organizationId, { onlyActive: true });
  let service = input.serviceId ? services.find((s) => s.id === input.serviceId) ?? null : null;
  let requestedProId: string | null = input.professionalId ?? null;
  let requestedLocationId: string | null = input.locationId ?? null;
  let rentalMinutes: number | null = input.durationMinutes ?? null;
  let partySize = normalizeParty(input.partySize);
  /** Primera visita: grupo entre el que se reparte un cliente NUEVO al que nadie pidió (ver `first-visit.ts`). */
  let firstVisitPoolIds: string[] | undefined;

  // REGLA 1: solo se reserva lo que se ofreció.
  if (input.requireOffer) {
    if (!input.conversationId) {
      throw new BookingError(
        "invalid",
        "Se necesita la conversación para validar la oferta"
      );
    }
    const offers = await getOffers(input.organizationId, input.conversationId);
    const offered = findOffered(offers, input.startUtc);
    if (!offered) {
      throw new BookingError(
        "slot_not_offered",
        "Ese horario no se ofreció en esta conversación",
        offers
      );
    }
    service = matchByName(services, offered.serviceName ?? undefined) ?? service;
    requestedProId = offered.professionalId ?? requestedProId;
    // Para cuántas personas se calculó la oferta (la duración ya las incluye): esa manda.
    partySize = normalizeParty(offered.partySize ?? partySize);
    if (offered.locationId) {
      // Se ofreció reservar un lugar: la duración sale de la oferta.
      requestedLocationId = offered.locationId;
      rentalMinutes = offered.durationMinutes ?? rentalMinutes;
    }
  }

  // UNA sola cita activa por contacto: para otro horario se REPROGRAMA o se cancela, no se agenda otra.
  // Se compara solo contra citas del mismo tipo (reales con reales, de prueba con de prueba). La regla es de las
  // citas con una PERSONA: reservar un lugar (salón, sala…) ni la dispara ni se cuenta (ver `findActiveSessionOf`).
  if (!requestedLocationId) {
    const already = await findActiveSessionOf(input.organizationId, contactId, isTest, input.now);
    if (already) {
      const label = labelInTz(already.scheduledAt.toISOString(), settings.timezone);
      const err = new BookingError(
        "already_booked",
        `${contactName || "Este contacto"} ya tiene una cita agendada: ${label}. Para cambiarla, reprográmala o cancélala.`
      );
      err.existingLabel = label;
      throw err;
    }
  }

  let slot: { startUtc: string };
  let professionalId: string | null = null;
  let location: AgendaLocation | null = null;
  let bookingMinutes: number | null = null;

  if (requestedLocationId) {
    // Reserva de un LUGAR (salón, sala…): no interviene ninguna persona.
    location = (await listLocations(input.organizationId, { onlyActive: true })).find((l) => l.id === requestedLocationId && l.bookable) ?? null;
    if (!location) throw new BookingError("invalid", "Ese lugar no se puede reservar");
    const minutes = rentalMinutes ?? location.rentalMinutes[0]!;
    if (!location.rentalMinutes.includes(minutes)) {
      throw new BookingError("invalid", `Ese lugar se reserva por ${location.rentalMinutes.join(", ")} minutos`);
    }
    bookingMinutes = minutes;
    // Cupo: un lugar con aforo no admite más personas de las que caben.
    if (location.capacity != null && partySize > location.capacity) {
      throw new BookingError("invalid", `${location.name} admite hasta ${location.capacity} personas`);
    }
    // Google Calendar del lugar: se refresca lo que tenga ocupado justo antes de validar.
    if (!isTest) await refreshForLocation(input.organizationId, location.id);
    const freeLocation = await findSlotForLocation(input.organizationId, location, input.startUtc, {
      now: input.now,
      settings,
      durationMinutes: minutes,
    });
    if (!freeLocation) {
      throw new BookingError(
        "slot_taken",
        "Ese horario ya no está disponible",
        await refreshLocationOffer(input.organizationId, input.conversationId, location, minutes, input.now)
      );
    }
    slot = freeLocation;
  } else {
    // Google Calendar (si la persona lo conectó): se refresca lo que tenga ocupado justo antes de validar.
    // Con tope de tiempo y a prueba de fallos: nunca frena ni rompe el agendado.
    if (requestedProId && !isTest) await refreshForProfessional(input.organizationId, requestedProId);

    // El operador puede fijar la hora de fin (duración propia, distinta a la del servicio): el
    // hueco se valida con ESA duración. Solo en el camino manual; el agente siempre usa la del servicio.
    const customMinutes = !input.requireOffer && input.durationMinutes ? input.durationMinutes : null;
    if (customMinutes) {
      service = {
        ...(service ?? {
          id: "",
          name: "",
          catalogItemId: null,
          professionalIds: [],
          active: true,
          extraMinutesPerPerson: 0,
          pricePerPerson: false,
        }),
        durationMinutes: customMinutes,
      };
      bookingMinutes = customMinutes;
    } else if (service && partySize > 1) {
      // Un grupo puede alargar la cita (según el servicio): el hueco se valida con la duración TOTAL.
      const total = partyMinutes(service.durationMinutes, service.extraMinutesPerPerson, partySize);
      if (total !== service.durationMinutes) {
        service = { ...service, durationMinutes: total };
        bookingMinutes = total;
      }
    }

    // Primera visita: un cliente NUEVO al que nadie pidió se reparte solo entre el grupo del negocio, una y una.
    if (!requestedProId && !location && !requestedLocationId && !input.professionalId) {
      // Regla opcional: si falla su consulta, el agendado sigue como siempre (nunca lo rompe).
      try {
        const pool = await getFirstVisitPool(input.organizationId);
        if (pool.length > 0 && (await isFirstVisit(input.organizationId, contactId, { includeTest: isTest }))) {
          firstVisitPoolIds = pool;
        }
      } catch (err) {
        console.warn(`[agenda] primera visita: no pude consultar la regla: ${err}`);
      }
    }

    // REGLA 2 (primera mitad): el hueco debe seguir libre AHORA.
    const found = await findSlotForAny(input.organizationId, input.startUtc, {
      now: input.now,
      settings,
      service,
      professionalId: requestedProId,
      contactId,
      includeTest: isTest,
      firstVisitPoolIds,
    });
    if (!found) {
      // La persona pedida se ocupó a esa hora: ¿otra persona que da el mismo servicio sigue libre?
      // Si sí, se le dice al cliente en vez de dejarlo solo con otros horarios de la misma persona.
      let other: { name: string; requestedName: string | null; label: string } | undefined;
      let extra: OfferedSlot[] = [];
      if (requestedProId) {
        const anyone = await findSlotForAny(input.organizationId, input.startUtc, {
          now: input.now,
          settings,
          service,
          professionalId: null,
          contactId,
          includeTest: isTest,
        }).catch(() => null);
        if (anyone?.professionalId && anyone.professionalId !== requestedProId) {
          const [alt, asked] = await Promise.all([
            getProfessional(input.organizationId, anyone.professionalId),
            getProfessional(input.organizationId, requestedProId),
          ]);
          if (alt) {
            other = { name: alt.name, requestedName: asked?.name ?? null, label: anyone.slot.label };
            extra = [
              {
                startUtc: anyone.slot.startUtc,
                label: anyone.slot.label,
                serviceName: service?.name ?? null,
                durationMinutes: service?.durationMinutes ?? null,
                professionalId: alt.id,
                partySize,
              },
            ];
          }
        }
      }
      throw new BookingError(
        "slot_taken",
        "Ese horario ya no está disponible",
        await refreshOffer(input.organizationId, input.conversationId, {
          now: input.now,
          service,
          professionalId: requestedProId,
          partySize,
          extra,
          includeTest: isTest,
        }),
        other
      );
    }
    slot = found.slot;
    professionalId = found.professionalId;
  }
  let professional = professionalId
    ? await getProfessional(input.organizationId, professionalId)
    : null;
  let professionalName = professional?.name ?? null;

  const leadRows = await db
    .select({ id: schema.lead.id })
    .from(schema.lead)
    .where(
      scoped(
        schema.lead.organizationId,
        input.organizationId,
        eq(schema.lead.contactId, contactId)
      )
    )
    .limit(1);

  const durationMinutes = bookingMinutes ?? service?.durationMinutes ?? settings.slotMinutes;
  // Lugar compartido con tope de atenciones al mismo tiempo (sillón, cabina…): el hueco ya se validó
  // arriba, pero dos confirmaciones a la vez podrían llenar el último. Se cierra con un candado por
  // lugar y un conteo dentro de la misma transacción. Sin tope (lo normal) este camino no cambia.
  const placeFor = async (pro: typeof professional) =>
    pro?.locationId && !isTest
      ? (await listLocations(input.organizationId).catch(() => [])).find(
          (l) => l.id === pro.locationId && l.maxConcurrent
        ) ?? null
      : null;
  let place = await placeFor(professional);

  let booking!: BookingRow;
  // Hasta 2 intentos: sin persona pedida, dos confirmaciones simultáneas del mismo instante elegían a LA MISMA persona y la
  // segunda salía con «ese horario se ocupó» aunque otra persona seguía libre. Al perder se vuelve a elegir (ya con la
  // cita de la ganadora a la vista) y solo si no hay nadie más se responde «ocupado» con alternativas.
  for (let attempt = 0; ; attempt++) {
  try {
    // UNA transacción: 1) candado del LUGAR + conteo de la capacidad simultánea (solo si el lugar tiene tope),
    // 2) candado por calendario + re-verificación del traslape de la PERSONA, 3) INSERT. Un lugar con N atenciones
    // a la vez solo se llena cuando ya hay N; la propia persona nunca atiende dos a la vez. Orden de candados fijo
    // (lugar y luego calendario) para no abrazarse con otra transacción.
    const inserted = await db.transaction(async (tx) => {
      if (!isTest) {
        await lockPlaceAndAssertRoom(tx, {
          organizationId: input.organizationId,
          place,
          allowedPlaces: professional?.placeNumbers ?? null,
          startUtc: slot.startUtc,
          durationMinutes,
        });
        await lockAndAssertFree(tx, {
          organizationId: input.organizationId,
          professionalId,
          locationId: location?.id ?? null,
          professionalLocationId: professional?.locationId ?? null,
          startUtc: new Date(slot.startUtc),
          durationMinutes,
        });
      }
      return tx
        .insert(schema.booking)
        .values({
          id: newId("booking"),
          organizationId: input.organizationId,
          kind: "session",
          source: input.source === "ai" ? "ai" : "manual",
          contactId,
          // Una cita de recepción no trae conversación: se liga a la más reciente del contacto para que le lleguen los
          // recordatorios y el «¿Cómo te fue?» (el barrido los une por conversación). Subconsulta en el mismo INSERT.
          conversationId:
            input.conversationId ??
            (isTest
              ? null
              : sql<string | null>`(select c.id from conversation c where c.organization_id = ${input.organizationId} and c.contact_id = ${contactId} and c.is_test = false order by c.created_at desc limit 1)`),
          leadId: leadRows[0]?.id ?? null,
          scheduledAt: new Date(slot.startUtc),
          durationMinutes,
          professionalId,
          locationId: location?.id ?? null,
          serviceName: location ? location.name : service?.name || null,
          // Copia histórica: si el negocio cambia de conector, esta cita conserva
          // el que le tocó y sigue hablando con él al moverse o cancelarse.
          connector: connectorForBooking(settings.connector, service),
          isTest,
          notes: input.notes ?? null,
          partySize,
          companions: input.companions?.trim() ? input.companions.trim().slice(0, 500) : null,
        })
        .returning();
    });
    booking = inserted[0]!;
    break;
  } catch (err) {
    // REGLA 2 (segunda mitad): la llave única (mismo instante) y la re-verificación del traslape dentro de la
    // transacción cierran la carrera. Dos confirmaciones simultáneas — la perdedora sale por aquí, sin cita creada.
    // Lo mismo si el lugar compartido se llenó en el ínterin.
    if (
      attempt === 0 &&
      !requestedProId &&
      !location &&
      !isTest &&
      (isUniqueViolation(err) || err instanceof SlotOverlapError)
    ) {
      const again = await findSlotForAny(input.organizationId, input.startUtc, {
        now: input.now,
        settings,
        service,
        professionalId: null,
        contactId,
        firstVisitPoolIds,
      }).catch(() => null);
      if (again?.professionalId && again.professionalId !== professionalId) {
        professionalId = again.professionalId;
        professional = await getProfessional(input.organizationId, professionalId);
        professionalName = professional?.name ?? null;
        place = await placeFor(professional);
        continue;
      }
    }
    if (isUniqueViolation(err) || err instanceof SlotOverlapError || err instanceof PlaceFullError) {
      throw new BookingError(
        "slot_taken",
        "Ese horario acaba de ocuparse",
        location
          ? await refreshLocationOffer(input.organizationId, input.conversationId, location, bookingMinutes ?? location.rentalMinutes[0]!, input.now)
          : await refreshOffer(input.organizationId, input.conversationId, {
              now: input.now,
              service,
              professionalId: requestedProId,
              partySize,
              includeTest: isTest,
            })
      );
    }
    throw err;
  }
  }

  if (!isTest) {
    void dispatchEvent(input.organizationId, "booking.created", {
      bookingId: booking.id,
      contactId,
      conversationId: input.conversationId ?? null,
      scheduledAt: booking.scheduledAt.toISOString(),
      durationMinutes: booking.durationMinutes,
      serviceName: booking.serviceName,
      source: booking.source,
    });
  }

  // La oferta cumplió su propósito.
  if (input.conversationId) {
    await clearOffers(input.organizationId, input.conversationId).catch(
      (err) => {
        console.warn(`[agenda] no pude limpiar la oferta: ${err}`);
      }
    );
  }

  // La conversación queda con quien atenderá la cita, salvo que ya tenga agente
  // asignado (no se le quita a nadie) — excepto en el modo «con quien tenga la
  // cita» (Negocio → Agenda), donde el chat SIEMPRE pasa al profesional.
  // Un fallo aquí no revierte la cita.
  if (input.conversationId && professional?.userId && !isTest) {
    const [orgCfg] = await db
      .select({ auto: schema.organization.autoAssign, mode: schema.organization.assignMode })
      .from(schema.organization)
      .where(eq(schema.organization.id, input.organizationId))
      .limit(1);
    const follow = Boolean(orgCfg?.auto) && orgCfg?.mode === "con_cita";
    await db
      .update(schema.conversation)
      .set({ assignedUserId: professional.userId, updatedAt: new Date() })
      .where(
        and(
          eq(schema.conversation.id, input.conversationId),
          follow ? undefined : isNull(schema.conversation.assignedUserId)
        )
      )
      .catch((err) => {
        console.warn(`[agenda] no pude asignar la conversación: ${err}`);
      });
  }

  // Efectos secundarios: ninguno puede revertir la cita.
  let delivered = await deliverMeeting(booking, settings, contactName);
  // Espejo en el Google Calendar de quien atiende (y de su ubicación), si lo conectaron. Con el conector
  // «google-meet», el evento nace con su enlace de Meet y la cita lo recibe aquí (antes de avisar al cliente).
  delivered = await mirrorCreate(delivered, {
    contactName,
    timezone: settings.timezone,
    meet: wantsMeet(delivered, settings),
    // Si el negocio invita por Google Calendar y ya tenemos el correo del cliente, queda como invitado del evento.
    inviteEmail: settings.inviteClients ? await getClientEmail(input.organizationId, contactId) : null,
  });
  await advanceLeadAfterBooking(
    input.organizationId,
    contactId,
    input.source === "ai" ? "bot" : "dueno",
    settings.afterBookingStageId
  ).catch((err) => {
    console.warn(`[agenda] avance de etapa falló: ${err}`);
  });
  // Nota, servicio y monto del trato: los pone el sistema, no el modelo (en el turno
  // que agenda, el agente solo puede hacer UNA acción y no alcanza a escribirlos).
  if (!isTest) {
    await recordBookingOnLead(input.organizationId, contactId, delivered).catch((err) => {
      console.warn(`[agenda] no pude anotar la cita en el trato: ${err}`);
    });
  }

  publish(input.organizationId, {
    type: "booking.updated",
    data: { bookingId: delivered.id },
  });

  // Aviso por Telegram al equipo (cita de prueba no): quién agendó, para cuándo y con quién.
  if (!isTest) {
    void notifyBookingCreated(input.organizationId, delivered, {
      contactName,
      timezone: settings.timezone,
      professionalName,
    });
  }

  return {
    booking: delivered,
    locationName: location?.name ?? null,
    locationTotal:
      location && location.hourlyPriceCents != null
        ? { cents: rentalTotalCents(location.hourlyPriceCents, booking.durationMinutes), currency: location.priceCurrency }
        : null,
    professionalName,
    professionalUserId: professional?.userId ?? null,
    meetingLink: delivered.meetingLink,
    linkPending: delivered.linkPending,
    label: labelInTz(slot.startUtc, settings.timezone),
  };
}

/**
 * Bloqueo de DÍAS COMPLETOS (de `fromDay` a `toDay`, inclusive): un bloqueo por día, de
 * 00:00 a 00:00 en la zona del negocio, para que cada día se vea y se pueda quitar solo. Un
 * día que ya tiene su bloqueo se salta (no falla todo el rango).
 */
export async function createWholeDayBlocks(input: {
  organizationId: string;
  fromDay: string;
  toDay: string;
  notes?: string | null;
  professionalId?: string | null;
  locationId?: string | null;
}): Promise<{ created: number; skipped: number }> {
  const settings = await getSettings(input.organizationId);
  const days = wholeDaysBetween(input.fromDay, input.toDay, settings.timezone);
  if (!days) {
    throw new BookingError("invalid", `Rango de días no válido (máximo ${MAX_BLOCK_DAYS} días)`);
  }
  let created = 0;
  let skipped = 0;
  for (const d of days) {
    try {
      await createBlock({
        organizationId: input.organizationId,
        startUtc: d.startUtc,
        durationMinutes: d.minutes,
        notes: input.notes ?? null,
        professionalId: input.professionalId ?? null,
        locationId: input.locationId ?? null,
      });
      created++;
    } catch (err) {
      if (err instanceof BookingError && err.code === "slot_taken") skipped++;
      else throw err;
    }
  }
  return { created, skipped };
}

export async function createBlock(input: {
  organizationId: string;
  startUtc: string;
  durationMinutes: number;
  notes?: string | null;
  /** Bloqueo de UNA persona (vacaciones, día libre). Sin él, bloquea a todo el negocio. */
  professionalId?: string | null;
  /** Cierre de UN lugar (mantenimiento de la salón, evento privado…). */
  locationId?: string | null;
}): Promise<BookingRow> {
  if (Number.isNaN(Date.parse(input.startUtc))) {
    throw new BookingError("invalid", "Instante inválido");
  }
  const db = getDb();
  // La persona o el lugar tienen que ser de ESTA organización (un id ajeno cerraría la agenda de otro negocio).
  if (input.professionalId) {
    const [own] = await db
      .select({ id: schema.agendaProfessional.id })
      .from(schema.agendaProfessional)
      .where(scoped(schema.agendaProfessional.organizationId, input.organizationId, eq(schema.agendaProfessional.id, input.professionalId)))
      .limit(1);
    if (!own) throw new BookingError("not_found", "Persona no encontrada");
  }
  if (input.locationId) {
    const [own] = await db
      .select({ id: schema.agendaLocation.id })
      .from(schema.agendaLocation)
      .where(scoped(schema.agendaLocation.organizationId, input.organizationId, eq(schema.agendaLocation.id, input.locationId)))
      .limit(1);
    if (!own) throw new BookingError("not_found", "Lugar no encontrado");
  }
  try {
    const inserted = await db
      .insert(schema.booking)
      .values({
        id: newId("booking"),
        organizationId: input.organizationId,
        kind: "block",
        source: "manual",
        professionalId: input.professionalId ?? null,
        locationId: input.locationId ?? null,
        scheduledAt: new Date(input.startUtc),
        durationMinutes: input.durationMinutes,
        notes: input.notes ?? null,
      })
      .returning();
    const block = inserted[0]!;
    publish(input.organizationId, {
      type: "booking.updated",
      data: { bookingId: block.id },
    });
    return block;
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new BookingError("slot_taken", "Ese horario ya está ocupado");
    }
    throw err;
  }
}

export async function rescheduleBooking(input: {
  organizationId: string;
  bookingId: string;
  startUtc: string;
  now?: Date;
  /** Pasar la cita a OTRO profesional (además de moverla de hora; puede ser la misma hora). */
  professionalId?: string | null;
  /** Motivo interno, opcional, con el que alguien del equipo la movió desde el CRM. */
  reason?: string | null;
}): Promise<BookingResult> {
  const db = getDb();
  const booking = await getOwnBooking(input.organizationId, input.bookingId);
  if (booking.status === "cancelada") {
    throw new BookingError("invalid", "La cita está cancelada");
  }

  const settings = await getSettings(input.organizationId);
  // excludeBookingId: la propia cita no debe bloquearse a sí misma.
  // Se mueve con el MISMO profesional y la misma duración con que nació, salvo
  // que se pida otro (cambio de persona): entonces valen SU horario y su agenda.
  const pros = await listProfessionals(input.organizationId, { onlyActive: true });
  const newProId =
    input.professionalId && input.professionalId !== booking.professionalId && !booking.locationId
      ? input.professionalId
      : null;
  let targetPro = booking.professionalId
    ? pros.find((p) => p.id === booking.professionalId) ?? null
    : null;
  if (newProId) {
    const candidate = pros.find((p) => p.id === newProId) ?? null;
    if (!candidate) throw new BookingError("invalid", "Esa persona no está disponible para agendar");
    const services = await listServices(input.organizationId, { onlyActive: true });
    const service = matchByName(services, booking.serviceName ?? undefined);
    if (professionalsForService([candidate], service).length === 0) {
      throw new BookingError("invalid", "Esa persona no atiende este servicio");
    }
    targetPro = candidate;
  }
  // Una reserva de un LUGAR se mueve con el mismo lugar y la misma duración.
  const allLocations = booking.locationId || targetPro ? await listLocations(input.organizationId) : [];
  const ownLocation = booking.locationId ? allLocations.find((l) => l.id === booking.locationId) ?? null : null;
  const locationsById = new Map(allLocations.map((l) => [l.id, l] as const));
  const slot = ownLocation
    ? await findSlotForLocation(input.organizationId, ownLocation, input.startUtc, {
        excludeBookingId: booking.id,
        now: input.now,
        settings,
        durationMinutes: booking.durationMinutes,
      })
    : await findSlot(input.organizationId, input.startUtc, {
        excludeBookingId: booking.id,
        now: input.now,
        settings: targetPro ? settingsForPro(settings, targetPro) : settings,
        professionalId: targetPro?.id ?? booking.professionalId ?? undefined,
        professionalLocationId: targetPro?.locationId ?? null,
        weeklyHours: targetPro ? effectiveWeeklyHours(targetPro, locationsById, settings) : undefined,
        durationMinutes: booking.durationMinutes,
        sharedPlace: targetPro ? sharedPlaceOf(targetPro, locationsById) : undefined,
        includeTest: booking.isTest,
      });
  if (!slot) {
    throw new BookingError(
      "slot_taken",
      newProId
        ? "Esa persona no puede atender a esa hora: ya tiene otra cita, está fuera de su horario o no hay silla libre."
        : "Ese horario ya no está disponible"
    );
  }

  let next: BookingRow;
  try {
    // Mismo candado + re-verificación de traslape que al crear, dentro de la transacción del UPDATE.
    const updated = await db.transaction(async (tx) => {
      if (!booking.isTest) {
        const targetPlace = targetPro?.locationId ? locationsById.get(targetPro.locationId) ?? null : null;
        await lockPlaceAndAssertRoom(tx, {
          organizationId: input.organizationId,
          place: targetPlace?.maxConcurrent ? targetPlace : null,
          allowedPlaces: targetPro?.placeNumbers ?? null,
          startUtc: slot.startUtc,
          durationMinutes: booking.durationMinutes,
          excludeBookingId: booking.id,
        });
        await lockAndAssertFree(tx, {
          organizationId: input.organizationId,
          professionalId: newProId ?? booking.professionalId,
          locationId: booking.locationId,
          professionalLocationId: targetPro?.locationId ?? null,
          startUtc: new Date(slot.startUtc),
          durationMinutes: booking.durationMinutes,
          excludeBookingId: booking.id,
        });
      }
      return tx
        .update(schema.booking)
        .set({
          scheduledAt: new Date(slot.startUtc),
          updatedAt: new Date(),
          // Los recordatorios se calculan sobre la hora vieja: en la nueva toca mandarlos otra vez.
          remindersSent: [],
          ...(newProId ? { professionalId: newProId, gcalEventId: null, gcalLocationEventId: null } : {}),
        })
        .where(scoped(schema.booking.organizationId, input.organizationId, eq(schema.booking.id, booking.id)))
        .returning();
    });
    next = updated[0]!;
  } catch (err) {
    if (isUniqueViolation(err) || err instanceof SlotOverlapError || err instanceof PlaceFullError) {
      throw new BookingError("slot_taken", "Ese horario acaba de ocuparse");
    }
    throw err;
  }

  // Cambio de persona: el evento del calendario de la anterior se borra DESPUÉS de reasignar
  // (si el UPDATE falla, el evento original sigue donde estaba).
  if (newProId) await mirrorDelete(booking, settings.inviteClients);

  // Mover la reunión en el proveedor conserva el enlace: es la MISMA reunión,
  // en otra hora. Un fallo aquí no deshace nada — el enlace anterior sigue
  // sirviendo en la práctica.
  await withConnector(next, settings, async (conn, externalRef) => {
    await conn.updateMeeting(externalRef, {
      startUtc: slot.startUtc,
      durationMinutes: next.durationMinutes,
      timezone: settings.timezone,
    });
  });
  if (newProId) {
    const contactName = next.contactId ? await getContactName(input.organizationId, next.contactId) : "";
    next = await mirrorCreate(next, {
      contactName,
      timezone: settings.timezone,
      meet: wantsMeet(next, settings),
      inviteEmail: settings.inviteClients ? await getClientEmail(input.organizationId, next.contactId) : null,
    });
    // «Con quien tenga la cita»: el chat pasa a la nueva persona (un fallo aquí no revierte nada).
    if (next.conversationId && targetPro?.userId && !next.isTest) {
      const [cfg] = await db
        .select({ auto: schema.organization.autoAssign, mode: schema.organization.assignMode })
        .from(schema.organization)
        .where(eq(schema.organization.id, input.organizationId))
        .limit(1);
      if (cfg?.auto && cfg.mode === "con_cita") {
        await db
          .update(schema.conversation)
          .set({ assignedUserId: targetPro.userId, updatedAt: new Date() })
          .where(eq(schema.conversation.id, next.conversationId))
          .catch(() => {});
      }
    }
  } else {
    await mirrorUpdate(next, settings.timezone, settings.inviteClients);
  }

  publish(input.organizationId, {
    type: "booking.updated",
    data: { bookingId: next.id },
  });
  const moveReason = input.reason?.trim() || null;
  if (moveReason) {
    await db
      .update(schema.booking)
      .set({ changeReason: moveReason })
      .where(eq(schema.booking.id, next.id))
      .catch(() => undefined);
    next.changeReason = moveReason;
  }
  void notifyBookingMoved(input.organizationId, next.id, {
    professionalChanged: Boolean(newProId),
    reason: moveReason,
  });
  return {
    booking: next,
    meetingLink: next.meetingLink,
    linkPending: next.linkPending,
    label: labelInTz(slot.startUtc, settings.timezone),
    professionalChanged: Boolean(newProId),
    professionalName: targetPro?.name ?? null,
    professionalUserId: targetPro?.userId ?? null,
  };
}

/**
 * Reprograma la PRÓXIMA cita activa de la conversación. Es el camino del
 * agente: mover una cita no debería obligar a pausar la IA y pasarle el
 * problema a un humano.
 */
export async function rescheduleForConversation(input: {
  organizationId: string;
  conversationId: string;
  startUtc: string;
  now?: Date;
}): Promise<BookingResult> {
  const db = getDb();
  const now = input.now ?? new Date();

  const convRows = await db
    .select({ contactId: schema.conversation.contactId })
    .from(schema.conversation)
    .where(
      scoped(
        schema.conversation.organizationId,
        input.organizationId,
        eq(schema.conversation.id, input.conversationId)
      )
    )
    .limit(1);
  const conv = convRows[0];
  if (!conv) throw new BookingError("not_found", "Conversación no encontrada");

  // Mismas reglas que al crear: el instante nuevo tiene que haberse ofrecido.
  const offers = await getOffers(input.organizationId, input.conversationId);
  const offered = findOffered(offers, input.startUtc);
  if (!offered) {
    throw new BookingError(
      "slot_not_offered",
      "Ese horario no se ofreció en esta conversación",
      offers
    );
  }

  const rows = await db
    .select()
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        input.organizationId,
        and(
          eq(schema.booking.contactId, conv.contactId),
          eq(schema.booking.kind, "session"),
          eq(schema.booking.status, "agendada"),
          gte(schema.booking.scheduledAt, now)
        )
      )
    )
    .orderBy(asc(schema.booking.scheduledAt))
    .limit(1);

  const target = rows[0];
  if (!target) {
    throw new BookingError("not_found", "No hay una cita activa que mover");
  }

  // Lo ofrecido es de OTRO lugar (o de una persona, y la cita es de un lugar): no se mueve una cita a otro tipo
  // de reserva por esta vía; el cliente cancela y agenda la nueva.
  if ((offered.locationId ?? null) !== (target.locationId ?? null)) {
    throw new BookingError(
      "invalid",
      "Ese horario es de otro lugar: para cambiar de lugar hay que cancelar esta reserva y agendar la nueva"
    );
  }

  const result = await rescheduleBooking({
    organizationId: input.organizationId,
    bookingId: target.id,
    startUtc: input.startUtc,
    now: input.now,
    // Si lo ofrecido era de OTRA persona, la cita pasa a ella (cambio de persona; puede ser a la misma hora).
    professionalId: offered.professionalId ?? null,
  });
  await clearOffers(input.organizationId, input.conversationId).catch(() => {});
  return result;
}

/**
 * La ÚLTIMA cita de sesión del contacto que YA pasó (agendada o realizada), o null. Sirve para decirle «tu última cita
 * fue…» cuando pide reagendar y no tiene ninguna vigente, y para ofrecerle a la misma persona que lo atendió.
 */
export async function findLastPastSession(input: {
  organizationId: string;
  conversationId: string;
  now?: Date;
}): Promise<BookingRow | null> {
  const db = getDb();
  const [conv] = await db
    .select({ contactId: schema.conversation.contactId })
    .from(schema.conversation)
    .where(scoped(schema.conversation.organizationId, input.organizationId, eq(schema.conversation.id, input.conversationId)))
    .limit(1);
  if (!conv) return null;
  const rows = await db
    .select()
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        input.organizationId,
        and(
          eq(schema.booking.contactId, conv.contactId),
          eq(schema.booking.kind, "session"),
          eq(schema.booking.isTest, false),
          inArray(schema.booking.status, ["agendada", "realizada"]),
          lt(schema.booking.scheduledAt, input.now ?? new Date())
        )
      )
    )
    .orderBy(desc(schema.booking.scheduledAt))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * La PRÓXIMA cita activa (agendada, de sesión, a futuro) del contacto de una
 * conversación, o null. Fuente única para que el agente sepa qué cita tiene el
 * cliente y para mover/cancelar esa misma.
 */
export async function findNextActiveSession(input: {
  organizationId: string;
  conversationId: string;
  now?: Date;
}): Promise<BookingRow | null> {
  const db = getDb();
  const convRows = await db
    .select({ contactId: schema.conversation.contactId })
    .from(schema.conversation)
    .where(
      scoped(
        schema.conversation.organizationId,
        input.organizationId,
        eq(schema.conversation.id, input.conversationId)
      )
    )
    .limit(1);
  const conv = convRows[0];
  if (!conv) return null;
  const rows = await db
    .select()
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        input.organizationId,
        and(
          eq(schema.booking.contactId, conv.contactId),
          eq(schema.booking.kind, "session"),
          eq(schema.booking.status, "agendada"),
          gte(schema.booking.scheduledAt, input.now ?? new Date())
        )
      )
    )
    .orderBy(asc(schema.booking.scheduledAt))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Cancela la PRÓXIMA cita activa del cliente de la conversación (camino del
 * agente, igual que `rescheduleForConversation`). Devuelve la cita cancelada
 * y su etiqueta de fecha para confirmarle; `not_found` si no tiene ninguna.
 */
export async function cancelForConversation(input: {
  organizationId: string;
  conversationId: string;
  now?: Date;
}): Promise<{ booking: BookingRow; label: string }> {
  const target = await findNextActiveSession(input);
  if (!target) {
    throw new BookingError("not_found", "No hay una cita activa que cancelar");
  }
  await cancelBooking({
    organizationId: input.organizationId,
    bookingId: target.id,
  });
  const settings = await getSettings(input.organizationId);
  return {
    booking: target,
    label: labelInTz(target.scheduledAt.toISOString(), settings.timezone),
  };
}

/** Idempotente: cancelar una cita ya cancelada no falla ni cambia nada. */
export async function cancelBooking(input: {
  organizationId: string;
  bookingId: string;
  /** Motivo interno, opcional, con el que alguien del equipo la canceló desde el CRM. */
  reason?: string | null;
}): Promise<BookingRow> {
  const db = getDb();
  const booking = await getOwnBooking(input.organizationId, input.bookingId);
  if (booking.status === "cancelada") return booking;
  const reason = input.reason?.trim() || null;

  await db
    .update(schema.booking)
    .set({ status: "cancelada", updatedAt: new Date(), ...(reason ? { changeReason: reason } : {}) })
    .where(eq(schema.booking.id, booking.id));

  const settings = await getSettings(input.organizationId);
  await withConnector(booking, settings, async (conn, externalRef) => {
    await conn.deleteMeeting(externalRef);
  });
  await mirrorDelete(booking, settings.inviteClients);

  publish(input.organizationId, {
    type: "booking.updated",
    data: { bookingId: booking.id },
  });
  void notifyBookingCancelled(input.organizationId, booking.id, reason);
  return { ...booking, status: "cancelada", changeReason: reason ?? booking.changeReason };
}

/**
 * Borra la fila para siempre. Solo sobre una cita ya cerrada (cancelada,
 * realizada o no-show): una activa se cancela primero, nunca se borra viva —
 * así el conector externo (Zoom/Meet) siempre se liberó antes de perder el
 * registro.
 */
export async function deleteBooking(input: {
  organizationId: string;
  bookingId: string;
}): Promise<void> {
  const db = getDb();
  const booking = await getOwnBooking(input.organizationId, input.bookingId);
  if (booking.status === "agendada") {
    throw new BookingError(
      "invalid",
      "Cancela la cita antes de borrarla"
    );
  }

  await db.delete(schema.booking).where(eq(schema.booking.id, booking.id));

  publish(input.organizationId, {
    type: "booking.updated",
    data: { bookingId: booking.id },
  });
}

export async function markBookingStatus(input: {
  organizationId: string;
  bookingId: string;
  status: "realizada" | "no_show";
}): Promise<void> {
  const db = getDb();
  const booking = await getOwnBooking(input.organizationId, input.bookingId);
  // Una cita cancelada libera su hueco: reactivarla como «realizada» o «no show» lo volvería a ocupar.
  if (booking.status === "cancelada") {
    throw new BookingError("invalid", "La cita está cancelada: agéndala de nuevo en vez de marcarla");
  }
  try {
    await db
      .update(schema.booking)
      .set({ status: input.status, updatedAt: new Date() })
      .where(eq(schema.booking.id, booking.id));
  } catch (err) {
    // Reactivar a `realizada` un instante que otra cita ya ocupa.
    if (isUniqueViolation(err)) {
      throw new BookingError("slot_taken", "Ese horario ya está ocupado");
    }
    throw err;
  }
  publish(input.organizationId, {
    type: "booking.updated",
    data: { bookingId: booking.id },
  });
}

/**
 * Reintenta la entrega de una cita que quedó sin enlace porque el proveedor
 * falló. Habla con el conector con el que NACIÓ la cita, no con el activo.
 *
 * Sin esto, un hipo del proveedor sería una pérdida silenciosa que nadie
 * repara — que es exactamente lo que pasa hoy en el fork.
 */
export async function retryMeetingLink(input: {
  organizationId: string;
  bookingId: string;
}): Promise<BookingResult> {
  const booking = await getOwnBooking(input.organizationId, input.bookingId);
  if (!booking.linkPending) {
    throw new BookingError("invalid", "Esta cita no tiene un enlace pendiente");
  }
  const settings = await getSettings(input.organizationId);
  const contactName = booking.contactId
    ? await getContactName(input.organizationId, booking.contactId)
    : "";
  let delivered = await deliverMeeting(booking, settings, contactName);
  // Google Meet: el enlace sale del evento de Calendar; si quedó pendiente se le agrega (o se lee) ahora.
  if (wantsMeet(delivered, settings)) {
    delivered = await ensureMeetLink(delivered, { contactName, timezone: settings.timezone });
  }

  publish(input.organizationId, {
    type: "booking.updated",
    data: { bookingId: delivered.id },
  });
  return {
    booking: delivered,
    meetingLink: delivered.meetingLink,
    linkPending: delivered.linkPending,
    label: labelInTz(delivered.scheduledAt.toISOString(), settings.timezone),
  };
}

/**
 * ¿Esta cita lleva Google Meet? Solo si su conector es `google-meet` y es virtual (una reserva de un LUGAR es
 * presencial). Si no hay calendario conectado el espejo no hace nada y la cita queda con «enlace pendiente».
 */
function wantsMeet(booking: BookingRow, settings: CalendarSettings): boolean {
  if (booking.isTest || booking.locationId) return false;
  return (booking.connector ?? settings.connector) === "google-meet";
}

/**
 * SANDBOX: la cita del Laboratorio lleva su enlace como una real (el chat de prueba tiene que verse igual que uno
 * real), pero SIN tocar ningún conector: ni se resuelve, ni se crea reunión, ni se escribe en un calendario. El enlace
 * sale de `sandboxMeetingLink` (el fijo de Ajustes, o uno de ejemplo si el conector es externo).
 */
async function deliverSandboxMeeting(booking: BookingRow, settings: CalendarSettings): Promise<BookingRow> {
  if (booking.locationId) return booking;
  const raw = booking.connector ?? settings.connector;
  if (!isConnectorId(raw)) return booking;
  const link = sandboxMeetingLink(raw, settings.meetingLink);
  if (!link || link === booking.meetingLink) return booking;
  return await persistDelivery(booking.id, { externalRef: booking.externalRef, meetingLink: link, linkPending: false });
}

/**
 * Crea la reunión en el proveedor y la guarda en la cita.
 *
 * SANDBOX: una cita del Laboratorio jamás llega a un conector. La aserción va
 * aquí, ANTES de resolver cuál es, para que valga igual para todos — hoy y
 * para el que agregue un fork mañana. (Sí lleva enlace: ver `deliverSandboxMeeting`.)
 */
async function deliverMeeting(
  booking: BookingRow,
  settings: CalendarSettings,
  contactName: string
): Promise<BookingRow> {
  if (booking.isTest) return await deliverSandboxMeeting(booking, settings);
  // La reserva de un LUGAR (salón, sala…) es presencial: no genera reunión virtual.
  if (booking.locationId) return booking;
  const rawConnector = booking.connector ?? settings.connector;
  // Conector retirado (Zoom/Meet): la cita conserva lo que ya tenía guardado
  // (enlace y referencia) y no se le entrega nada nuevo.
  if (!isConnectorId(rawConnector)) return booking;
  const connectorId: ConnectorId = rawConnector;

  try {
    const conn = await bindConnector(
      booking.organizationId,
      connectorId,
      settings
    );

    // Si la cita YA tiene reunión, esto es un reintento: se vuelve a leer, no
    // se crea otra. Sin esta rama, reintentar el enlace de un evento de Google
    // dejaría al dueño con dos citas en su calendario.
    const meeting =
      booking.externalRef && conn.refreshMeeting
        ? await conn.refreshMeeting(booking.externalRef)
        : await conn.createMeeting({
            topic: contactName ? `Cita — ${contactName}` : "Cita",
            startUtc: booking.scheduledAt.toISOString(),
            durationMinutes: booking.durationMinutes,
            timezone: settings.timezone,
            notes: booking.notes ?? undefined,
            requestId: booking.id,
          });

    return await persistDelivery(booking.id, {
      externalRef: meeting.externalId ?? booking.externalRef,
      meetingLink: meeting.joinUrl,
      // Un conector que promete enlace por cita y no lo trajo todavía deja la
      // cita "sin enlace" — reintentable. `enlace-fijo` sin sala configurada,
      // en cambio, no tiene nada pendiente: simplemente no hay enlace.
      linkPending: CONNECTOR_META[connectorId].perBookingLink && !meeting.joinUrl,
    });
  } catch (err) {
    console.warn(
      `[agenda] el conector ${connectorId} no pudo entregar la reunión: ${err}`
    );
    // La cita ya existe y se queda: el enlace es lo único que falta. Se
    // conserva la referencia externa si ya la había, para que el reintento
    // sepa que no debe crear otra reunión.
    return await persistDelivery(booking.id, {
      externalRef: booking.externalRef,
      meetingLink: null,
      linkPending: true,
    });
  }
}

async function persistDelivery(
  bookingId: string,
  values: {
    externalRef: string | null;
    meetingLink: string | null;
    linkPending: boolean;
  }
): Promise<BookingRow> {
  const db = getDb();
  const rows = await db
    .update(schema.booking)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(schema.booking.id, bookingId))
    .returning();
  return rows[0]!;
}

/**
 * Corre un efecto sobre el proveedor de una cita ya creada (mover, borrar).
 * Best-effort y con el mismo guardarraíl de sandbox. Sin `external_ref` no hay
 * nada que mover: el conector no generó reunión (p. ej. el enlace fijo).
 */
async function withConnector(
  booking: BookingRow,
  settings: CalendarSettings,
  run: (
    conn: Awaited<ReturnType<typeof bindConnector>>,
    externalRef: string
  ) => Promise<void>
): Promise<void> {
  if (booking.isTest || !booking.externalRef) return;
  const rawConnector = booking.connector ?? settings.connector;
  // Conector retirado (Zoom/Meet): no hay proveedor al cual mover o borrar.
  if (!isConnectorId(rawConnector)) return;
  const connectorId: ConnectorId = rawConnector;
  try {
    const conn = await bindConnector(
      booking.organizationId,
      connectorId,
      settings
    );
    await run(conn, booking.externalRef);
  } catch (err) {
    console.warn(`[agenda] efecto en ${connectorId} falló: ${err}`);
  }
}

/**
 * Alternativas frescas para re-ofrecer. Si hay conversación, quedan
 * REGISTRADAS como su nueva oferta: el cliente puede aceptar una de inmediato
 * y la validación seguirá siendo válida.
 */
async function refreshOffer(
  organizationId: string,
  conversationId: string | null | undefined,
  opts: {
    now?: Date;
    /** Se conservan en la nueva oferta: si no, al reservar se perdería la duración. */
    service?: AgendaService | null;
    professionalId?: string | null;
    /** Para cuántas personas es la oferta: se conserva, o al aceptar una se perdería el grupo. */
    partySize?: number;
    /** Huecos que van primero en la nueva oferta (p. ej. el de otra persona libre a esa misma hora). */
    extra?: OfferedSlot[];
    /** Conversación del Laboratorio: las citas de prueba también ocupan. */
    includeTest?: boolean;
  }
): Promise<OfferedSlot[]> {
  let fresh: AvailableSlot[] = [];
  try {
    fresh = (
      await computeAvailabilityFor(organizationId, {
        now: opts.now,
        service: opts.service,
        professionalId: opts.professionalId,
        limit: FRESH_ALTERNATIVES,
        includeTest: opts.includeTest,
      })
    ).slice(0, FRESH_ALTERNATIVES);
  } catch (err) {
    console.warn(`[agenda] no pude calcular alternativas: ${err}`);
    return [];
  }
  const offers: OfferedSlot[] = [
    ...(opts.extra ?? []),
    ...fresh.map((s) => ({
      startUtc: s.startUtc,
      label: s.label,
      serviceName: opts.service?.name ?? null,
      durationMinutes: opts.service?.durationMinutes ?? null,
      professionalId: opts.professionalId ?? null,
      partySize: opts.partySize ?? 1,
    })),
  ];
  if (conversationId && offers.length > 0) {
    await replaceOffers(organizationId, conversationId, offers).catch((err) => {
      console.warn(`[agenda] no pude registrar la nueva oferta: ${err}`);
    });
  }
  return offers;
}

/** Alternativas frescas para re-ofrecer cuando el LUGAR se ocupó (se registran como la nueva oferta). */
async function refreshLocationOffer(
  organizationId: string,
  conversationId: string | null | undefined,
  location: AgendaLocation,
  minutes: number,
  now?: Date
): Promise<OfferedSlot[]> {
  let fresh: AvailableSlot[] = [];
  try {
    fresh = await computeLocationAvailability(organizationId, location, { durationMinutes: minutes, now, limit: FRESH_ALTERNATIVES });
  } catch (err) {
    console.warn(`[agenda] no pude calcular alternativas del lugar: ${err}`);
    return [];
  }
  const offers: OfferedSlot[] = fresh.map((s) => ({
    startUtc: s.startUtc,
    label: s.label,
    serviceName: location.name,
    durationMinutes: minutes,
    professionalId: null,
    locationId: location.id,
  }));
  if (conversationId && offers.length > 0) {
    await replaceOffers(organizationId, conversationId, offers).catch((err) => {
      console.warn(`[agenda] no pude registrar la nueva oferta: ${err}`);
    });
  }
  return offers;
}

async function getOwnBooking(
  organizationId: string,
  bookingId: string
): Promise<BookingRow> {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        eq(schema.booking.id, bookingId)
      )
    )
    .limit(1);
  if (!rows[0]) throw new BookingError("not_found", "Cita no encontrada");
  return rows[0];
}

/**
 * Los datos de una cita listos para el mensaje de confirmación: quién es el
 * cliente, qué servicio, cuándo, con quién y DÓNDE. Todo sale de la cita y de
 * los recursos reales del negocio; lo que no existe va vacío (la plantilla
 * omite esa línea). Nunca lanza por un dato faltante.
 */
export async function describeBooking(
  organizationId: string,
  booking: BookingRow
): Promise<ConfirmationData> {
  const settings = await getSettings(organizationId);
  const when = booking.scheduledAt;
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const fecha = cap(
    new Intl.DateTimeFormat("es-MX", {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: settings.timezone,
    }).format(when)
  );
  const hora = new Intl.DateTimeFormat("es-MX", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: settings.timezone,
  }).format(when);

  const professional = booking.professionalId
    ? await getProfessional(organizationId, booking.professionalId).catch(() => null)
    : null;
  const locationId = booking.locationId ?? professional?.locationId ?? null;
  const location = locationId
    ? (await listLocations(organizationId).catch(() => [])).find((l) => l.id === locationId) ?? null
    : null;
  const clientName = booking.contactId
    ? (await getContactName(organizationId, booking.contactId).catch(() => "")).trim()
    : "";

  return {
    // Los contactos de prueba del Laboratorio llevan «[Prueba] …»: no es un nombre.
    nombre: clientName.startsWith("[") ? null : clientName.split(/\s+/)[0] || null,
    servicio: booking.locationId ? null : booking.serviceName,
    fecha,
    hora,
    duracion: booking.durationMinutes ? formatDuration(booking.durationMinutes) : null,
    profesional: professional?.name ?? null,
    lugar: location?.name ?? null,
    direccion: location?.address ?? null,
    mapa: shortMapUrl(location?.googleMapsUrl ?? location?.appleMapsUrl),
    mapa_google: shortMapUrl(location?.googleMapsUrl),
    mapa_apple: shortMapUrl(location?.appleMapsUrl),
    enlace: booking.meetingLink ?? null,
    ...(await calendarLines(organizationId, booking, settings.inviteClients)),
  };
}

/**
 * Qué se le ofrece al cliente para tener la cita en su calendario:
 *  - invitación de Google (el negocio la tiene encendida, quien atiende tiene su calendario conectado y ya hay correo):
 *    Google la manda y la mantiene al día, así que NO se manda el enlace .ics (duplicaría el evento);
 *  - invitación encendida y disponible, pero sin correo todavía: se pide el correo, y mientras tanto va el enlace;
 *  - en cualquier otro caso: el enlace «Agregar a mi calendario» (.ics), solo para citas de un cliente.
 */
async function calendarLines(
  organizationId: string,
  booking: BookingRow,
  inviteClients: boolean
): Promise<{ calendario: string | null; invitacion: string | null }> {
  if (booking.kind !== "session") return { calendario: null, invitacion: null };
  const ics = calendarUrlFor(booking.id);
  if (!inviteClients || !(await canInviteClient(booking))) return { calendario: ics, invitacion: null };
  const email = await getClientEmail(organizationId, booking.contactId);
  return email
    ? { calendario: null, invitacion: "📧 La invitación de Google Calendar llega a tu correo y se actualiza sola" }
    : { calendario: ics, invitacion: "📧 ¿La quieres en tu Google Calendar? Mándame tu correo y te llega la invitación" };
}

async function getContactName(organizationId: string, contactId: string): Promise<string> {
  return (await findContactName(organizationId, contactId)) ?? "";
}

/** El nombre del contacto, o null si no existe EN ESTA organización. */
async function findContactName(organizationId: string, contactId: string): Promise<string | null> {
  const db = getDb();
  const rows = await db
    .select({ name: schema.contact.name })
    .from(schema.contact)
    .where(
      scoped(
        schema.contact.organizationId,
        organizationId,
        eq(schema.contact.id, contactId)
      )
    )
    .limit(1);
  return rows[0] ? rows[0].name ?? "" : null;
}

/**
 * El lead avanza a la siguiente etapa abierta al agendar — solo hacia adelante,
 * nunca retrocede.
 *
 * Pasa por `moveLeadToStage`, la única puerta que puede escribir `stage_id`:
 * mover el lead y registrar el movimiento en la bitácora son la misma
 * operación. Escribir el UPDATE aquí no truena, solo hace que las gráficas
 * mientan meses después — y hay un test de vigilancia que lo impide.
 */
/**
 * Al agendar: si el negocio eligió una etapa (Negocio → Agenda), el trato pasa a ella;
 * si no, avanza una etapa abierta como siempre. Con etapa elegida NUNCA retrocede un
 * trato (uno que ya va más adelante se queda donde está) y, si esa etapa ya no existe,
 * se cae al avance de siempre.
 */
async function advanceLeadAfterBooking(
  organizationId: string,
  contactId: string,
  source: "bot" | "dueno",
  targetStageId: string | null
): Promise<void> {
  if (!targetStageId) return advanceLeadStage(organizationId, contactId, source);
  const db = getDb();
  const stages = await db
    .select({
      id: schema.pipelineStage.id,
      position: schema.pipelineStage.position,
      kind: schema.pipelineStage.kind,
      isStaff: schema.pipelineStage.isStaff,
    })
    .from(schema.pipelineStage)
    .where(scoped(schema.pipelineStage.organizationId, organizationId));
  const target = stages.find((s) => s.id === targetStageId);
  // Una etapa elegida que ya es «Perdido» o STAFF no es un destino válido (pediría motivo / sacaría al cliente del
  // embudo): se cae al avance de siempre.
  if (!target || !isBookingTarget(target)) return advanceLeadStage(organizationId, contactId, source);
  const leads = await db
    .select({ id: schema.lead.id, stageId: schema.lead.stageId })
    .from(schema.lead)
    .where(scoped(schema.lead.organizationId, organizationId, eq(schema.lead.contactId, contactId)))
    .limit(1);
  const lead = leads[0];
  if (!lead) return;
  const current = stages.find((s) => s.id === lead.stageId);
  if (current && current.position >= target.position) return;
  await moveLeadToStage({
    organizationId,
    leadId: lead.id,
    toStageId: target.id,
    source,
    extra: { lastActivityAt: new Date() },
  });
}

async function advanceLeadStage(
  organizationId: string,
  contactId: string,
  source: "bot" | "dueno"
): Promise<void> {
  const db = getDb();
  const leads = await db
    .select({ id: schema.lead.id, stageId: schema.lead.stageId })
    .from(schema.lead)
    .where(
      scoped(
        schema.lead.organizationId,
        organizationId,
        eq(schema.lead.contactId, contactId)
      )
    )
    .limit(1);
  const lead = leads[0];
  if (!lead) return;

  const stages = await db
    .select({
      id: schema.pipelineStage.id,
      position: schema.pipelineStage.position,
      kind: schema.pipelineStage.kind,
      isStaff: schema.pipelineStage.isStaff,
    })
    .from(schema.pipelineStage)
    .where(scoped(schema.pipelineStage.organizationId, organizationId))
    .orderBy(asc(schema.pipelineStage.position));

  // Nunca cae en STAFF (abierta, pero del equipo) ni se mueve desde una ancla.
  const nextOpen = nextOpenStage(stages, lead.stageId);
  if (!nextOpen) return; // ya está en la última etapa de venta (o en una ancla)

  await moveLeadToStage({
    organizationId,
    leadId: lead.id,
    toStageId: nextOpen.id,
    source,
    extra: { lastActivityAt: new Date() },
  });
}

/**
 * Deja constancia de una cita real en el contacto y su trato: una nota con lo
 * agendado, el servicio en la Ficha y el monto del Catálogo (solo si el trato
 * todavía no tiene uno: nunca se pisa lo que alguien capturó).
 */
async function recordBookingOnLead(
  organizationId: string,
  contactId: string,
  booking: BookingRow
): Promise<void> {
  if (booking.locationId || !booking.serviceName) return;
  const db = getDb();
  const info = await describeBooking(organizationId, booking);

  await upsertFicha({
    organizationId,
    contactId,
    ficha: { servicio: booking.serviceName, cita: `${info.fecha} ${info.hora}` },
  }).catch((err) => console.warn(`[agenda] no pude guardar la ficha: ${err}`));

  const stamped = `[IA] Cita agendada: ${booking.serviceName} — ${info.fecha} ${info.hora}${
    info.profesional ? ` con ${info.profesional}` : ""
  }${info.duracion ? ` (${info.duracion})` : ""}`;
  const contacts = await db
    .select({ notes: schema.contact.notes })
    .from(schema.contact)
    .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)))
    .limit(1);
  if (contacts[0] && !contacts[0].notes?.split("\n").includes(stamped)) {
    await db
      .update(schema.contact)
      .set({
        notes: contacts[0].notes ? `${contacts[0].notes}\n${stamped}` : stamped,
        updatedAt: new Date(),
      })
      .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)));
  }

  const svc = await db
    .select({
      catalogItemId: schema.agendaService.catalogItemId,
      pricePerPerson: schema.agendaService.pricePerPerson,
    })
    .from(schema.agendaService)
    .where(
      scoped(
        schema.agendaService.organizationId,
        organizationId,
        eq(schema.agendaService.name, booking.serviceName)
      )
    )
    .limit(1);
  const catId = svc[0]?.catalogItemId ?? null;
  const items = await db
    .select({
      id: schema.catalogItem.id,
      priceCents: schema.catalogItem.priceCents,
      offerPriceCents: schema.catalogItem.offerPriceCents,
      currency: schema.catalogItem.currency,
    })
    .from(schema.catalogItem)
    .where(
      scoped(
        schema.catalogItem.organizationId,
        organizationId,
        catId ? eq(schema.catalogItem.id, catId) : eq(schema.catalogItem.name, booking.serviceName)
      )
    )
    .limit(1);
  const item = items[0];
  const unitCents =
    item && item.priceCents != null
      ? item.offerPriceCents != null && item.offerPriceCents < item.priceCents
        ? item.offerPriceCents
        : item.priceCents
      : null;
  // Si el servicio cobra por persona, el monto del trato es el del servicio × las personas que van.
  const cents = unitCents == null ? null : partyAmount(unitCents, svc[0]?.pricePerPerson ?? false, booking.partySize);

  // Historial del contacto: una fila por cita, con el concepto del Catálogo (el monto queda solo para informes).
  await recordBookingItem({
    organizationId,
    contactId,
    bookingId: booking.id,
    concept: booking.partySize > 1 ? `${booking.serviceName} (${booking.partySize} personas)` : booking.serviceName,
    catalogItemId: item?.id ?? catId,
    scheduledAt: booking.scheduledAt,
    amountCents: cents,
    currency: item?.currency ?? null,
  });
  // Una cita próxima sube la prioridad del trato.
  await refreshLeadPriorities(organizationId, contactId);

  if (cents == null) return;
  await db
    .update(schema.lead)
    .set({ amountCents: cents, currency: item?.currency ?? null, updatedAt: new Date() })
    .where(
      scoped(
        schema.lead.organizationId,
        organizationId,
        and(eq(schema.lead.contactId, contactId), isNull(schema.lead.amountCents))
      )
    );
}

/** Citas que ocupan agenda de verdad. */
const ACTIVE_STATUSES = ["agendada", "realizada"] as const;

/**
 * La próxima cita activa del contacto (agendada, de hoy en adelante), si tiene una. Es la regla de «una sola cita
 * activa»: la usa el motor de agenda al crear, para el camino del agente y el del operador por igual.
 */
async function findActiveSessionOf(
  organizationId: string,
  contactId: string,
  isTest: boolean,
  now = new Date()
): Promise<{ id: string; scheduledAt: Date } | null> {
  const rows = await getDb()
    .select({ id: schema.booking.id, scheduledAt: schema.booking.scheduledAt })
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        and(
          eq(schema.booking.contactId, contactId),
          eq(schema.booking.kind, "session"),
          // Las reservas de un LUGAR no cuentan: la regla es de citas con una persona.
          isNull(schema.booking.locationId),
          eq(schema.booking.isTest, isTest),
          inArray(schema.booking.status, [...ACTIVE_STATUSES]),
          gte(schema.booking.scheduledAt, now)
        )
      )
    )
    .orderBy(asc(schema.booking.scheduledAt))
    .limit(1);
  return rows[0] ?? null;
}

/** 23505 = unique_violation de Postgres. */
/** El lugar compartido ya tiene todas sus atenciones simultáneas ocupadas a esa hora. */
export class PlaceFullError extends Error {
  constructor() {
    super("El lugar ya está lleno a esa hora");
    this.name = "PlaceFullError";
  }
}

/**
 * ¿La cita nueva ENTRA en el lugar compartido? Entra si existe un acomodo de todas las citas encimadas en
 * lugares distintos, respetando qué lugares puede usar cada persona (ver `placeFits`).
 */
async function placeAccepts(
  conn: Pick<ReturnType<typeof getDb>, "select">,
  organizationId: string,
  place: AgendaLocation,
  allowedPlaces: number[] | null,
  startUtc: string,
  minutes: number,
  excludeBookingId?: string
): Promise<boolean> {
  if (!place.maxConcurrent) return true;
  const members = await conn
    .select({ id: schema.agendaProfessional.id, placeNumbers: schema.agendaProfessional.placeNumbers, })
    .from(schema.agendaProfessional)
    .where(scoped(schema.agendaProfessional.organizationId, organizationId, eq(schema.agendaProfessional.locationId, place.id)));
  if (members.length === 0) return true;
  const allowedBy = new Map(
    members.map((m) => [m.id, normalizePlaceNumbers(m.placeNumbers, place.maxConcurrent!)] as const)
  );
  const start = new Date(startUtc);
  const end = new Date(start.getTime() + minutes * 60_000);
  const rows = await conn
    .select({
      id: schema.booking.id,
      scheduledAt: schema.booking.scheduledAt,
      durationMinutes: schema.booking.durationMinutes,
      professionalId: schema.booking.professionalId,
    })
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        and(
          inArray(
            schema.booking.professionalId,
            members.map((m) => m.id)
          ),
          eq(schema.booking.kind, "session"),
          eq(schema.booking.isTest, false),
          inArray(schema.booking.status, ["agendada", "realizada"]),
          gte(schema.booking.scheduledAt, new Date(start.getTime() - 24 * 3600_000)),
          lt(schema.booking.scheduledAt, new Date(end.getTime() + 24 * 3600_000))
        )
      )
    );
  const existing = rows
    .filter((r) => r.id !== excludeBookingId)
    .map((r) => ({
    startUtc: r.scheduledAt.toISOString(),
    endUtc: new Date(r.scheduledAt.getTime() + r.durationMinutes * 60_000).toISOString(),
    allowed: r.professionalId ? allowedBy.get(r.professionalId) ?? null : null,
  }));
  return placeFits(
    existing,
    {
      startUtc: start.toISOString(),
      endUtc: end.toISOString(),
      allowed: normalizePlaceNumbers(allowedPlaces, place.maxConcurrent),
    },
    place.maxConcurrent
  );
}

/**
 * Candado del lugar compartido + conteo de su capacidad simultánea, dentro de la transacción de quien escribe.
 * Sin tope (`place` nulo) no hace nada. Con tope N, solo falla cuando la cita nueva ya no ENTRA (ya hay N).
 */
export async function lockPlaceAndAssertRoom(
  tx: Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0],
  input: {
    organizationId: string;
    place: AgendaLocation | null;
    allowedPlaces: number[] | null;
    startUtc: string;
    durationMinutes: number;
    excludeBookingId?: string;
  }
): Promise<void> {
  if (!input.place?.maxConcurrent) return;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`place:${input.place.id}`}))`);
  const ok = await placeAccepts(
    tx,
    input.organizationId,
    input.place,
    input.allowedPlaces,
    input.startUtc,
    input.durationMinutes,
    input.excludeBookingId
  );
  if (!ok) throw new PlaceFullError();
}

function isUniqueViolation(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const code = (err as { code?: unknown }).code;
  if (code === "23505") return true;
  // Drizzle envuelve el error del driver: el código real viaja en `cause`.
  const cause = (err as { cause?: unknown }).cause;
  return (
    typeof cause === "object" &&
    cause !== null &&
    (cause as { code?: unknown }).code === "23505"
  );
}
