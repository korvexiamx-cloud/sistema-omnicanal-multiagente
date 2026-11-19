import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import {
  GcalError,
  addAttendee,
  addMeetToEvent,
  deleteEvent,
  getEvent,
  insertEvent,
  insertEventWithMeet,
  meetUrlOf,
  patchEvent,
} from "@/server/agenda/gcal/client";
import { gcalConfigured } from "@/server/agenda/gcal/config";
import {
  getLinkForLocation,
  getLinkForProfessional,
  markLinkError,
  type GcalLink,
} from "@/server/agenda/gcal/links";
import { getProfessional } from "@/server/agenda/resources";

/**
 * CRM → Google. Cada cita con persona asignada se refleja como un evento en el
 * calendario de esa persona y, si su ubicación tiene calendario, también en el
 * de la ubicación. Reglas del motor (igual que los conectores de reunión):
 *  - se escribe primero la verdad en el CRM; esto es best-effort y NUNCA lanza;
 *  - una cita del Laboratorio jamás llega a Google;
 *  - el evento lleva `crmBooking` para que la importación no lo cuente dos veces.
 */

type BookingRow = typeof schema.booking.$inferSelect;

type Targets = { pro: GcalLink | null; loc: GcalLink | null };

async function targetsFor(
  organizationId: string,
  professionalId: string | null,
  locationId: string | null = null
): Promise<Targets> {
  // Reserva de un LUGAR (salón, sala…): solo cuenta el calendario del lugar.
  if (!professionalId && locationId) {
    const locLink = await getLinkForLocation(organizationId, locationId);
    return { pro: null, loc: locLink?.status === "connected" ? locLink : null };
  }
  if (!professionalId) return { pro: null, loc: null };
  const proLink = await getLinkForProfessional(organizationId, professionalId);
  const pro = await getProfessional(organizationId, professionalId);
  const locLink = pro?.locationId ? await getLinkForLocation(organizationId, pro.locationId) : null;
  return {
    pro: proLink?.status === "connected" ? proLink : null,
    loc: locLink?.status === "connected" ? locLink : null,
  };
}

function eligible(booking: BookingRow): boolean {
  return gcalConfigured() && !booking.isTest && booking.kind === "session" && (!!booking.professionalId || !!booking.locationId);
}

async function guarded(link: GcalLink, run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (err) {
    console.warn(`[gcal] espejo en ${link.id} falló: ${err}`);
    await markLinkError(link.id, err instanceof Error ? err.message : String(err), err instanceof GcalError && err.authBroken).catch(
      () => {}
    );
  }
}

/** Google crea la conferencia en segundo plano: si la respuesta vino `pending`, se relee unas veces. */
const MEET_POLL_TRIES = 3;
const MEET_POLL_MS = 800;

async function pollMeetUrl(link: GcalLink, eventId: string): Promise<string | null> {
  for (let i = 0; i < MEET_POLL_TRIES; i++) {
    await new Promise((r) => setTimeout(r, MEET_POLL_MS));
    const url = meetUrlOf(await getEvent(link, eventId));
    if (url) return url;
  }
  return null;
}

/** Guarda el enlace de Meet en la cita y quita el «enlace pendiente». */
async function saveMeetLink(booking: BookingRow, url: string): Promise<BookingRow> {
  const rows = await getDb()
    .update(schema.booking)
    .set({ meetingLink: url, linkPending: false, updatedAt: new Date() })
    .where(eq(schema.booking.id, booking.id))
    .returning();
  return rows[0] ?? { ...booking, meetingLink: url, linkPending: false };
}

/**
 * Crea el evento en el calendario de quien atiende (y en el de la ubicación). Con `ctx.meet` el evento de la
 * PERSONA lleva una conferencia de Google Meet y su enlace queda como el enlace de la cita. Devuelve la cita
 * ya actualizada (con el enlace, si lo hubo) para que el aviso al cliente lo incluya. Best-effort: NUNCA lanza;
 * si Meet falla, la cita queda con «enlace pendiente» y se puede reintentar (`ensureMeetLink`).
 */
export async function mirrorCreate(
  booking: BookingRow,
  ctx: {
    contactName: string;
    timezone: string;
    meet?: boolean;
    /** Correo del cliente: queda como invitado del evento y Google le manda la invitación. */
    inviteEmail?: string | null;
  }
): Promise<BookingRow> {
  let current = booking;
  try {
    if (!eligible(booking)) return booking;
    const { pro, loc } = await targetsFor(booking.organizationId, booking.professionalId, booking.locationId);
    if (!pro && !loc) return booking;

    const summary = [ctx.contactName ? `Cita — ${ctx.contactName}` : "Cita", booking.serviceName].filter(Boolean).join(" · ");
    const description = [booking.notes, booking.meetingLink ? `Enlace: ${booking.meetingLink}` : null].filter(Boolean).join("\n");
    const body = {
      summary,
      description: description || undefined,
      startUtc: booking.scheduledAt.toISOString(),
      durationMinutes: booking.durationMinutes,
      timezone: ctx.timezone,
      bookingId: booking.id,
    };

    const patch: { gcalEventId?: string; gcalLocationEventId?: string } = {};
    let meetUrl = null as string | null;
    if (pro) {
      await guarded(pro, async () => {
        // Meet solo para la persona (no para el calendario del lugar) y solo si la cita es virtual.
        const r = await insertEventWithMeet(pro, body, Boolean(ctx.meet) && !booking.locationId, ctx.inviteEmail);
        patch.gcalEventId = r.id;
        meetUrl = r.meetUrl ?? (ctx.meet && !booking.locationId ? await pollMeetUrl(pro, r.id) : null);
      });
    }
    if (loc) {
      await guarded(loc, async () => {
        patch.gcalLocationEventId = await insertEvent(loc, body);
      });
    }
    if (patch.gcalEventId || patch.gcalLocationEventId) {
      await getDb().update(schema.booking).set(patch).where(eq(schema.booking.id, booking.id));
      current = { ...current, ...patch };
    }
    if (meetUrl) current = await saveMeetLink(current, meetUrl);
  } catch (err) {
    console.warn(`[gcal] mirrorCreate falló: ${err}`);
  }
  return current;
}

/**
 * Reintento de «enlace pendiente» de una cita con Google Meet: si ya tiene evento le agrega la conferencia (o lee
 * la que Google terminó de crear); si no tiene evento, lo crea con Meet. Nunca duplica eventos. Best-effort.
 */
export async function ensureMeetLink(
  booking: BookingRow,
  ctx: { contactName: string; timezone: string }
): Promise<BookingRow> {
  try {
    if (!eligible(booking) || booking.locationId) return booking;
    if (!booking.gcalEventId) return await mirrorCreate(booking, { ...ctx, meet: true });
    const { pro } = await targetsFor(booking.organizationId, booking.professionalId, null);
    if (!pro) return booking;
    let url = null as string | null;
    await guarded(pro, async () => {
      url = await addMeetToEvent(pro, booking.gcalEventId!, booking.id);
      if (!url) url = await pollMeetUrl(pro, booking.gcalEventId!);
    });
    return url ? await saveMeetLink(booking, url) : booking;
  } catch (err) {
    console.warn(`[gcal] ensureMeetLink falló: ${err}`);
    return booking;
  }
}

/** `notify`: Google avisa al cliente invitado de que la cita se movió. */
export async function mirrorUpdate(booking: BookingRow, timezone: string, notify = false): Promise<void> {
  try {
    if (!eligible(booking) || (!booking.gcalEventId && !booking.gcalLocationEventId)) return;
    const { pro, loc } = await targetsFor(booking.organizationId, booking.professionalId, booking.locationId);
    const when = {
      startUtc: booking.scheduledAt.toISOString(),
      durationMinutes: booking.durationMinutes,
      timezone,
    };
    if (pro && booking.gcalEventId) await guarded(pro, () => patchEvent(pro, booking.gcalEventId!, when, notify));
    if (loc && booking.gcalLocationEventId) await guarded(loc, () => patchEvent(loc, booking.gcalLocationEventId!, when));
  } catch (err) {
    console.warn(`[gcal] mirrorUpdate falló: ${err}`);
  }
}

/** `notify`: Google avisa al cliente invitado de que la cita se canceló (y le quita el evento). */
export async function mirrorDelete(booking: BookingRow, notify = false): Promise<void> {
  try {
    if (!eligible(booking) || (!booking.gcalEventId && !booking.gcalLocationEventId)) return;
    const { pro, loc } = await targetsFor(booking.organizationId, booking.professionalId, booking.locationId);
    if (pro && booking.gcalEventId) await guarded(pro, () => deleteEvent(pro, booking.gcalEventId!, notify));
    if (loc && booking.gcalLocationEventId) await guarded(loc, () => deleteEvent(loc, booking.gcalLocationEventId!));
    await getDb()
      .update(schema.booking)
      .set({ gcalEventId: null, gcalLocationEventId: null })
      .where(eq(schema.booking.id, booking.id));
  } catch (err) {
    console.warn(`[gcal] mirrorDelete falló: ${err}`);
  }
}

/**
 * ¿Se le puede mandar la invitación de Google a esta cita? Solo si la cita es de un cliente (no de prueba ni de un lugar)
 * y quien la atiende tiene su Google Calendar conectado. Lo usa el mensaje de confirmación para saber si ofrece el
 * enlace «Agregar a mi calendario» (no hay invitación) o pide el correo.
 */
export async function canInviteClient(booking: BookingRow): Promise<boolean> {
  try {
    if (!eligible(booking) || booking.locationId || !booking.professionalId) return false;
    const { pro } = await targetsFor(booking.organizationId, booking.professionalId, null);
    return Boolean(pro);
  } catch {
    return false;
  }
}

/**
 * Invita al cliente a una cita que YA se espejó (el correo llegó después de agendar): lo agrega como invitado del
 * evento y Google le manda la invitación. Si la cita todavía no tiene evento, lo crea con el invitado. `true` si el
 * cliente quedó invitado. Best-effort: nunca lanza.
 */
export async function inviteClientToBooking(
  booking: BookingRow,
  email: string,
  ctx: { contactName: string; timezone: string; meet?: boolean }
): Promise<boolean> {
  try {
    if (!(await canInviteClient(booking))) return false;
    if (!booking.gcalEventId) {
      const after = await mirrorCreate(booking, { ...ctx, inviteEmail: email });
      return Boolean(after.gcalEventId);
    }
    const { pro } = await targetsFor(booking.organizationId, booking.professionalId, null);
    if (!pro) return false;
    let ok = false;
    await guarded(pro, async () => {
      ok = await addAttendee(pro, booking.gcalEventId!, email);
    });
    return ok;
  } catch (err) {
    console.warn(`[gcal] inviteClientToBooking falló: ${err}`);
    return false;
  }
}
