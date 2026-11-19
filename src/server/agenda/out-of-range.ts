import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { dayIntervalsWithExtra, mergeIntervals } from "@/lib/extra-hours";
import { clockLabel, createThrottle, mostLikely, outOfRangeReason } from "@/lib/out-of-range";
import { weekdayKeyOf } from "@/lib/time/slots";
import { effectiveWeeklyHours } from "@/server/agenda/availability";
import { timeTargets } from "@/server/agenda/choose-slot";
import { listExtraHours } from "@/server/agenda/extra-hours";
import {
  listLocations,
  professionalsForService,
  type AgendaLocation,
  type AgendaService,
  type Professional,
} from "@/server/agenda/resources";
import type { CalendarSettings } from "@/server/agenda/settings";
import { notifyBookingOutOfRange } from "@/server/notify/events";

/** Un mismo cliente que insiste con la misma fecha y hora avisa una sola vez en medio día. */
const shouldNotify = createThrottle(12 * 60 * 60 * 1000);

/**
 * El cliente pidió una fecha (y quizá una hora) que cae FUERA del horario: se le avisa al dueño por Telegram (si lo
 * tiene encendido en «Avisos»). Corre sin esperar y nunca lanza: no puede frenar ni romper la respuesta al cliente.
 */
export async function noteOutOfRangeAttempt(input: {
  organizationId: string;
  conversationId: string;
  settings: CalendarSettings;
  /** Día pedido, YYYY-MM-DD en la zona del negocio (ya validado: ni pasado ni más allá del horizonte). */
  day: string;
  /** Lo último que escribió el cliente, del más nuevo al más viejo. */
  texts: string[];
  professionals: Professional[];
  service: AgendaService | null;
  pro: Professional | null;
  loc: AgendaLocation | null;
}): Promise<void> {
  try {
    const { settings, day } = input;
    const weekday = weekdayKeyOf(day, settings.timezone);
    if (!weekday) return;

    // Quién podría atender: el lugar, la persona pedida, las que dan ese servicio, o el horario general.
    const locationsById = new Map((await listLocations(input.organizationId)).map((l) => [l.id, l] as const));
    let weeklies: { intervals: { start: string; end: string }[]; proId: string | null; locId: string | null }[];
    if (input.loc) {
      const hours = input.loc.weeklyHours ?? settings.weeklyHours;
      weeklies = [{ intervals: hours[weekday] ?? [], proId: null, locId: input.loc.id }];
    } else {
      const candidates = input.pro
        ? [input.pro]
        : input.professionals.length > 0
          ? professionalsForService(input.professionals, input.service)
          : [];
      weeklies =
        candidates.length > 0
          ? candidates.map((p) => ({
              intervals: effectiveWeeklyHours(p, locationsById, settings)[weekday] ?? [],
              proId: p.id,
              locId: null,
            }))
          : [{ intervals: settings.weeklyHours[weekday] ?? [], proId: null, locId: null }];
    }

    // Más el horario extra de esa fecha (abrir horas) de cada uno.
    const merged: { start: string; end: string }[] = [];
    for (const w of weeklies) {
      const extras = await listExtraHours(input.organizationId, {
        fromDay: day,
        toDay: day,
        scope: { professionalId: w.proId, locationId: w.locId },
      }).catch(() => []);
      merged.push(...dayIntervalsWithExtra(w.intervals, extras.map((e) => ({ day: e.day, start: e.start, end: e.end })), day));
    }
    const intervals = mergeIntervals(merged);

    // Lo que dijo el cliente: la primera lectura de hora que aparezca en sus mensajes recientes.
    let targets: Set<string> | null = null;
    for (const t of input.texts) {
      targets = timeTargets(t);
      if (targets) break;
    }

    const reason = outOfRangeReason(intervals, targets);
    if (!reason) return;

    const likely = targets ? mostLikely(targets) : null;
    const whenLabel = `${new Intl.DateTimeFormat("es-MX", { timeZone: settings.timezone, weekday: "long", day: "numeric", month: "long" }).format(
      new Date(`${day}T12:00:00Z`)
    )}${reason === "outside_hours" && likely ? ` a las ${clockLabel(likely)}` : ""}`;
    if (!shouldNotify(`${input.organizationId}:${input.conversationId}:${day}:${likely ?? ""}:${reason}`)) return;

    const [row] = await getDb()
      .select({
        isTest: schema.conversation.isTest,
        contactName: schema.contact.name,
        assignedUserId: schema.conversation.assignedUserId,
        assignedTeamId: schema.conversation.assignedTeamId,
      })
      .from(schema.conversation)
      .innerJoin(schema.contact, eq(schema.contact.id, schema.conversation.contactId))
      .where(and(eq(schema.conversation.organizationId, input.organizationId), eq(schema.conversation.id, input.conversationId)))
      .limit(1);
    if (!row || row.isTest) return;

    await notifyBookingOutOfRange(input.organizationId, {
      conversationId: input.conversationId,
      contactName: row.contactName,
      whenLabel,
      reason,
      userId: row.assignedUserId,
      teamId: row.assignedTeamId,
    });
  } catch (err) {
    console.warn("[agenda] aviso de intento fuera de horario falló:", err);
  }
}
