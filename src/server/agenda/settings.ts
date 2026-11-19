import { DEFAULT_CALENDAR_ALARMS, normalizeCalendarAlarms } from "@/lib/ics";
import { eq } from "drizzle-orm";
import { normalizeConfirmationTemplate } from "@/lib/booking-confirmation";
import { getDb, schema } from "@/lib/db";
import type { CalendarReminder } from "@/lib/db/schema";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import {
  DEFAULT_CONNECTOR,
  isConnectorId,
  type ConnectorId,
} from "@/lib/agenda-connectors";
import {
  isValidInterval,
  isValidTimeZone,
  WEEKDAYS,
  type Interval,
  type WeekdayKey,
} from "@/lib/time/slots";

/**
 * 015 — La configuración de la agenda del negocio (una por organización):
 * lectura con defaults y upsert normalizado.
 */

export type WeeklyHours = Partial<Record<WeekdayKey, Interval[]>>;

const DEFAULT_TIMEZONE = "America/Mexico_City";

/** L-V 09:00-18:00 — se ajusta en Ajustes → Agenda. */
const DEFAULT_WEEKLY_HOURS: WeeklyHours = {
  mon: [{ start: "09:00", end: "18:00" }],
  tue: [{ start: "09:00", end: "18:00" }],
  wed: [{ start: "09:00", end: "18:00" }],
  thu: [{ start: "09:00", end: "18:00" }],
  fri: [{ start: "09:00", end: "18:00" }],
};

export type CalendarSettings = {
  weeklyHours: WeeklyHours;
  slotMinutes: number;
  bufferMinutes: number;
  minNoticeHours: number;
  /** Aviso mínimo en minutos (fuente de verdad); si falta, `minNoticeHours` × 60. */
  minNoticeMinutes?: number;
  maxDaysAhead: number;
  timezone: string;
  /** Cómo se entrega la reunión. */
  connector: ConnectorId;
  /** Sala fija del conector `enlace-fijo`; null ⇒ citas sin link. */
  meetingLink: string | null;
  /** Recordatorios automáticos de cita: los que el dueño quiera, a la hora que elija. */
  remindersEnabled: boolean;
  reminders: CalendarReminder[];
  /** Mensaje de confirmación de cita con {variables}; null = la plantilla por defecto. */
  confirmationMessage: string | null;
  /** Mensaje cuando una cita se mueve; null = la plantilla por defecto. */
  rescheduleMessage: string | null;
  /** Mensaje cuando una cita se cancela; null = la plantilla por defecto. */
  cancelMessage: string | null;
  /** Etapa del pipeline a la que pasa el trato al agendar; null = avanza una etapa abierta. */
  afterBookingStageId: string | null;
  /** Resolver citas pasadas desde la agenda registrando la venta. Opcional; apagado por defecto. */
  closeFlowEnabled: boolean;
  /** Parpadeo amarillo de las citas terminadas sin resolver. Opcional; apagado por defecto. */
  pendingHighlightEnabled: boolean;
  /** LED rojo en el menú con una cita en curso o por resolver. Opcional; apagado por defecto. */
  attentionLedEnabled: boolean;
  /** Bloqueo total de citas: el agente no ofrece, agenda, mueve ni cancela citas. Apagado por defecto. */
  appointmentsBlocked: boolean;
  /** Explicación que el agente da cuando piden un día en que el negocio no atiende. null = solo dice el horario. */
  closedDaysNote: string | null;
  /** «¿Cómo te fue?» después de la cita. Apagado por defecto. */
  postServiceEnabled: boolean;
  /** Texto propio ({nombre}, {servicio}); null = el de por defecto. */
  postServiceMessage: string | null;
  /** Agrupar citas: se ofrecen primero los huecos pegados a una cita del mismo día. Opcional; apagado por defecto. */
  clusterBookings: boolean;
  /** Invitar al cliente por Google Calendar (necesita el calendario de quien atiende conectado). */
  inviteClients: boolean;
  /** Alarmas (minutos antes) del evento que el cliente agrega a su calendario; hasta 3. */
  calendarAlarms: number[];
};

/** Lo que ve una instancia recién encendida: útil sin configurar nada. */
export const DEFAULT_CALENDAR_SETTINGS: CalendarSettings = {
  weeklyHours: DEFAULT_WEEKLY_HOURS,
  slotMinutes: 30,
  bufferMinutes: 0,
  minNoticeHours: 2,
  minNoticeMinutes: 120,
  maxDaysAhead: 365,
  timezone: DEFAULT_TIMEZONE,
  connector: DEFAULT_CONNECTOR,
  meetingLink: null,
  remindersEnabled: false,
  reminders: [],
  confirmationMessage: null,
  rescheduleMessage: null,
  cancelMessage: null,
  afterBookingStageId: null,
  closeFlowEnabled: false,
  pendingHighlightEnabled: false,
  attentionLedEnabled: false,
  appointmentsBlocked: false,
  closedDaysNote: null,
  postServiceEnabled: false,
  postServiceMessage: null,
  clusterBookings: false,
  inviteClients: false,
  calendarAlarms: [...DEFAULT_CALENDAR_ALARMS],
};

const MAX_REMINDERS = 6;
/** Hasta 30 días antes; menos de 5 min no tiene sentido (el barrido corre cada 5). */
const REMINDER_MINUTES = { min: 5, max: 30 * 24 * 60 } as const;

/** Lo que se lee de la base: descarta lo que no tenga forma, sin consultar plantillas. */
function normalizeReminderShape(input: unknown): CalendarReminder[] {
  if (!Array.isArray(input)) return [];
  const out: CalendarReminder[] = [];
  for (const raw of input) {
    if (typeof raw !== "object" || raw === null) continue;
    const r = raw as Record<string, unknown>;
    const minutes = Number(r.minutesBefore);
    if (typeof r.id !== "string" || !r.id || !Number.isFinite(minutes)) continue;
    out.push({
      id: r.id,
      minutesBefore: clampInt(minutes, REMINDER_MINUTES.min, REMINDER_MINUTES.max),
      message: normalizeLink(typeof r.message === "string" ? r.message : null),
      templateId: typeof r.templateId === "string" && r.templateId ? r.templateId : null,
    });
  }
  return out;
}

/** Lo que llega de fuera: además valida plantillas, quita tiempos repetidos y ordena de más lejano a más cercano. */
async function normalizeReminders(
  organizationId: string,
  input: unknown
): Promise<CalendarReminder[]> {
  const shaped = normalizeReminderShape(
    Array.isArray(input)
      ? input.map((r) =>
          typeof r === "object" && r !== null && !(r as { id?: unknown }).id
            ? { ...r, id: newId("reminder") }
            : r
        )
      : input
  );
  const seen = new Set<number>();
  const out: CalendarReminder[] = [];
  for (const r of shaped) {
    if (seen.has(r.minutesBefore)) continue;
    seen.add(r.minutesBefore);
    out.push({ ...r, templateId: await validTemplateId(organizationId, r.templateId) });
  }
  return out.sort((a, b) => b.minutesBefore - a.minutesBefore).slice(0, MAX_REMINDERS);
}

export const LIMITS = {
  slotMinutes: { min: 10, max: 240 },
  bufferMinutes: { min: 0, max: 120 },
  minNoticeHours: { min: 0, max: 72 },
  // El aviso mínimo se captura en minutos, horas o días: hasta 60 días.
  minNoticeMinutes: { min: 0, max: 60 * 24 * 60 },
  // Hasta ~1 año: el dueño decide qué tan lejos puede agendar un cliente
  // (Mario, feedback real de WhatsApp — 60 días se quedaba corto).
  maxDaysAhead: { min: 1, max: 365 },
} as const;

export async function getSettings(
  organizationId: string
): Promise<CalendarSettings> {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.calendarSettings)
    .where(scoped(schema.calendarSettings.organizationId, organizationId))
    .limit(1);

  const row = rows[0];
  // Sin fila: la instancia recién encendida ya es usable.
  if (!row) return DEFAULT_CALENDAR_SETTINGS;

  return {
    weeklyHours: normalizeWeeklyHours(row.weeklyHours as WeeklyHours),
    slotMinutes: row.slotMinutes,
    bufferMinutes: row.bufferMinutes,
    minNoticeHours: row.minNoticeHours,
    minNoticeMinutes: row.minNoticeMinutes ?? row.minNoticeHours * 60,
    maxDaysAhead: row.maxDaysAhead,
    timezone: row.timezone,
    // Un conector que ya no existe en el código (p. ej. venías de un fork) no
    // puede dejar la agenda inservible: se degrada al soberano.
    connector: isConnectorId(row.connector) ? row.connector : DEFAULT_CONNECTOR,
    meetingLink: row.meetingLink,
    remindersEnabled: row.remindersEnabled,
    reminders: normalizeReminderShape(row.reminders),
    confirmationMessage: normalizeConfirmationTemplate(row.confirmationMessage),
    rescheduleMessage: normalizeConfirmationTemplate(row.rescheduleMessage),
    cancelMessage: normalizeConfirmationTemplate(row.cancelMessage),
    afterBookingStageId: row.afterBookingStageId ?? null,
    closeFlowEnabled: row.closeFlowEnabled,
    pendingHighlightEnabled: row.pendingHighlightEnabled,
    attentionLedEnabled: row.attentionLedEnabled,
    appointmentsBlocked: row.appointmentsBlocked,
    closedDaysNote: row.closedDaysNote?.trim() ? row.closedDaysNote : null,
    postServiceEnabled: row.postServiceEnabled,
    postServiceMessage: row.postServiceMessage?.trim() ? row.postServiceMessage : null,
    clusterBookings: row.clusterBookings,
    inviteClients: row.inviteClients,
    calendarAlarms: normalizeCalendarAlarms(row.calendarAlarms),
  };
}

export class CalendarSettingsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CalendarSettingsError";
  }
}

/**
 * Lo que llega de fuera, antes de normalizar: el horario y el conector vienen
 * sueltos porque su validación vive AQUÍ. Si el tipo estricto se exigiera en la
 * ruta, cada llamador tendría que hacer un cast — y un cast es justamente la
 * comprobación que no ocurre.
 */
type CalendarSettingsInput = Partial<
  Omit<CalendarSettings, "weeklyHours" | "connector" | "reminders">
> & {
  weeklyHours?: unknown;
  reminders?: unknown;
  connector?: string;
};

/** IDs de plantilla no vacíos que la organización realmente tiene aprobados. */
async function validTemplateId(
  organizationId: string,
  templateId: string | null
): Promise<string | null> {
  if (!templateId) return null;
  const db = getDb();
  const rows = await db
    .select({ id: schema.template.id })
    .from(schema.template)
    .where(
      scoped(
        schema.template.organizationId,
        organizationId,
        eq(schema.template.id, templateId),
        eq(schema.template.status, "approved")
      )
    )
    .limit(1);
  return rows[0]?.id ?? null;
}

/** Una etapa que de verdad es de esta organización; cualquier otra cosa = sin etapa. */
async function validStageId(organizationId: string, stageId: string | null): Promise<string | null> {
  if (!stageId) return null;
  const rows = await getDb()
    .select({ id: schema.pipelineStage.id })
    .from(schema.pipelineStage)
    .where(scoped(schema.pipelineStage.organizationId, organizationId, eq(schema.pipelineStage.id, stageId)))
    .limit(1);
  return rows[0]?.id ?? null;
}

export async function upsertSettings(
  organizationId: string,
  input: CalendarSettingsInput
): Promise<CalendarSettings> {
  const current = await getSettings(organizationId);

  const timezone = input.timezone ?? current.timezone;
  // Una zona desconocida rompería el motor entero: se rechaza al guardar.
  if (!isValidTimeZone(timezone)) {
    throw new CalendarSettingsError(`Zona horaria desconocida: ${timezone}`);
  }

  const connector = input.connector ?? current.connector;
  if (!isConnectorId(connector)) {
    throw new CalendarSettingsError(`Conector desconocido: ${connector}`);
  }

  const next: CalendarSettings = {
    weeklyHours: normalizeWeeklyHours(
      input.weeklyHours !== undefined ? input.weeklyHours : current.weeklyHours
    ),
    slotMinutes: clampInt(
      input.slotMinutes ?? current.slotMinutes,
      LIMITS.slotMinutes.min,
      LIMITS.slotMinutes.max
    ),
    bufferMinutes: clampInt(
      input.bufferMinutes ?? current.bufferMinutes,
      LIMITS.bufferMinutes.min,
      LIMITS.bufferMinutes.max
    ),
    minNoticeHours: 0, // se deriva de los minutos justo abajo (columna de compatibilidad)
    minNoticeMinutes: clampInt(
      input.minNoticeMinutes ??
        (input.minNoticeHours !== undefined ? input.minNoticeHours * 60 : undefined) ??
        current.minNoticeMinutes ??
        current.minNoticeHours * 60,
      LIMITS.minNoticeMinutes.min,
      LIMITS.minNoticeMinutes.max
    ),
    maxDaysAhead: clampInt(
      input.maxDaysAhead ?? current.maxDaysAhead,
      LIMITS.maxDaysAhead.min,
      LIMITS.maxDaysAhead.max
    ),
    timezone,
    connector,
    meetingLink: normalizeLink(
      input.meetingLink !== undefined ? input.meetingLink : current.meetingLink
    ),
    remindersEnabled: input.remindersEnabled ?? current.remindersEnabled,
    reminders: await normalizeReminders(
      organizationId,
      input.reminders !== undefined ? input.reminders : current.reminders
    ),
    confirmationMessage:
      input.confirmationMessage !== undefined
        ? normalizeConfirmationTemplate(input.confirmationMessage)
        : current.confirmationMessage,
    rescheduleMessage:
      input.rescheduleMessage !== undefined
        ? normalizeConfirmationTemplate(input.rescheduleMessage)
        : current.rescheduleMessage,
    cancelMessage:
      input.cancelMessage !== undefined
        ? normalizeConfirmationTemplate(input.cancelMessage)
        : current.cancelMessage,
    afterBookingStageId:
      input.afterBookingStageId !== undefined
        ? await validStageId(organizationId, input.afterBookingStageId)
        : current.afterBookingStageId,
    closeFlowEnabled: input.closeFlowEnabled ?? current.closeFlowEnabled,
    pendingHighlightEnabled: input.pendingHighlightEnabled ?? current.pendingHighlightEnabled,
    attentionLedEnabled: input.attentionLedEnabled ?? current.attentionLedEnabled,
    appointmentsBlocked: input.appointmentsBlocked ?? current.appointmentsBlocked,
    closedDaysNote:
      input.closedDaysNote !== undefined ? (input.closedDaysNote?.trim() ? input.closedDaysNote.trim().slice(0, 500) : null) : current.closedDaysNote,
    postServiceEnabled: input.postServiceEnabled ?? current.postServiceEnabled,
    postServiceMessage:
      input.postServiceMessage !== undefined
        ? input.postServiceMessage?.trim()
          ? input.postServiceMessage.trim().slice(0, 500)
          : null
        : current.postServiceMessage,
    clusterBookings: input.clusterBookings ?? current.clusterBookings,
    inviteClients: input.inviteClients ?? current.inviteClients,
    calendarAlarms:
      input.calendarAlarms !== undefined ? normalizeCalendarAlarms(input.calendarAlarms) : current.calendarAlarms,
  };

  next.minNoticeHours = Math.ceil((next.minNoticeMinutes ?? 0) / 60);

  const db = getDb();
  const values = {
    weeklyHours: next.weeklyHours,
    slotMinutes: next.slotMinutes,
    bufferMinutes: next.bufferMinutes,
    minNoticeHours: next.minNoticeHours,
    minNoticeMinutes: next.minNoticeMinutes,
    maxDaysAhead: next.maxDaysAhead,
    timezone: next.timezone,
    connector: next.connector,
    meetingLink: next.meetingLink,
    remindersEnabled: next.remindersEnabled,
    reminders: next.reminders,
    confirmationMessage: next.confirmationMessage,
    rescheduleMessage: next.rescheduleMessage,
    cancelMessage: next.cancelMessage,
    afterBookingStageId: next.afterBookingStageId,
    closeFlowEnabled: next.closeFlowEnabled,
    pendingHighlightEnabled: next.pendingHighlightEnabled,
    attentionLedEnabled: next.attentionLedEnabled,
    appointmentsBlocked: next.appointmentsBlocked,
    closedDaysNote: next.closedDaysNote,
    postServiceEnabled: next.postServiceEnabled,
    postServiceMessage: next.postServiceMessage,
    clusterBookings: next.clusterBookings,
    inviteClients: next.inviteClients,
    calendarAlarms: next.calendarAlarms,
  };
  await db
    .insert(schema.calendarSettings)
    .values({
      id: newId("calendarSettings"),
      organizationId,
      ...values,
    })
    .onConflictDoUpdate({
      target: schema.calendarSettings.organizationId,
      set: { ...values, updatedAt: new Date() },
    });

  return next;
}

/**
 * Descarta intervalos inválidos y días vacíos (día cerrado) y ordena por hora
 * de inicio. Se prefiere limpiar a rechazar: un día mal escrito no debe tumbar
 * el guardado completo del horario.
 */
export function normalizeWeeklyHours(input: unknown): WeeklyHours {
  const out: WeeklyHours = {};
  if (typeof input !== "object" || input === null) return out;
  const source = input as Record<string, unknown>;
  for (const day of WEEKDAYS) {
    const intervals = source[day];
    if (!Array.isArray(intervals)) continue;
    const valid = intervals
      .filter(isValidInterval)
      .sort((a, b) => a.start.localeCompare(b.start));
    if (valid.length > 0) out[day] = valid;
  }
  return out;
}

/** Cadena vacía o espacios ⇒ null (el campo es opcional de verdad). */
function normalizeLink(link: string | null | undefined): string | null {
  const trimmed = (link ?? "").trim();
  return trimmed.length > 0 ? trimmed : null;
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}
