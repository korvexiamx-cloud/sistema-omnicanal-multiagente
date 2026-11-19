import { z } from "zod";
import { apiError, parseBody, withAuth, withCapability } from "@/lib/api";
import { CONNECTOR_ORDER } from "@/lib/agenda-connectors";
import { weeklyHoursProblem } from "@/lib/time/slots";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import {
  CalendarSettingsError,
  getSettings,
  upsertSettings,
} from "@/server/agenda/settings";

export const dynamic = "force-dynamic";

/**
 * 015 — La configuración de la agenda del negocio.
 *
 * Una instancia sin configurar responde 200 con los defaults, no 404: la
 * agenda ya es usable el día que se enciende.
 *
 * Jamás devuelve credenciales de un conector — esas viven en su propio
 * endpoint y solo salen como últimos 4 dígitos.
 */
export const GET = withAuth(async (session) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const settings = await getSettings(session.organizationId);
  return Response.json({ settings });
});

const intervalSchema = z.object({
  start: z.string(),
  end: z.string(),
});

const putSchema = z.object({
  weeklyHours: z.record(z.string(), z.array(intervalSchema)).optional(),
  slotMinutes: z.number().optional(),
  bufferMinutes: z.number().optional(),
  minNoticeHours: z.number().optional(),
  minNoticeMinutes: z.number().optional(),
  maxDaysAhead: z.number().optional(),
  timezone: z.string().optional(),
  // El catálogo manda: un conector que no existe se rechaza aquí, y el
  // servicio lo vuelve a comprobar por si el llamador no es esta ruta.
  connector: z
    .string()
    .refine((v) => (CONNECTOR_ORDER as readonly string[]).includes(v), {
      message: "Conector desconocido",
    })
    .optional(),
  meetingLink: z.string().nullish(),
  remindersEnabled: z.boolean().optional(),
  // `undefined` = no lo tocaron; `null` o vacío = volver a la plantilla por defecto.
  confirmationMessage: z.string().max(5000).nullish(),
  rescheduleMessage: z.string().max(5000).nullish(),
  cancelMessage: z.string().max(5000).nullish(),
  // Etapa a la que pasa el trato al agendar; null/vacío = el avance de siempre.
  afterBookingStageId: z.string().max(100).nullish(),
  // Seguimiento de citas por resolver: todo opcional y apagado por defecto.
  closeFlowEnabled: z.boolean().optional(),
  pendingHighlightEnabled: z.boolean().optional(),
  attentionLedEnabled: z.boolean().optional(),
  // Bloqueo total de citas (apagado por defecto): el agente no ofrece, agenda, mueve ni cancela nada.
  appointmentsBlocked: z.boolean().optional(),
  // Por qué hay días sin atención (domingos, festivos…): lo explica el agente cuando piden uno de esos días.
  closedDaysNote: z.string().max(500).nullish(),
  // «¿Cómo te fue?» unas horas después de terminar la cita (apagado por defecto).
  postServiceEnabled: z.boolean().optional(),
  postServiceMessage: z.string().max(500).nullish(),
  // Agrupar citas (apagado por defecto): se ofrecen primero los huecos pegados a una cita del mismo día.
  clusterBookings: z.boolean().optional(),
  // Invitar al cliente por Google Calendar (apagado por defecto).
  inviteClients: z.boolean().optional(),
  // Alarmas del evento «Agregar a mi calendario» (minutos antes, hasta 3); [] = sin alarmas.
  calendarAlarms: z.array(z.number()).max(3).optional(),
  reminders: z
    .array(
      z.object({
        id: z.string().optional(),
        minutesBefore: z.number(),
        message: z.string().nullish(),
        templateId: z.string().nullish(),
      })
    )
    .max(6)
    .optional(),
});

/**
 * Guarda lo que se pueda salvar: los enteros fuera de rango se recortan y los
 * intervalos mal escritos se descartan, en vez de tumbar el horario entero por
 * una celda. Lo que sí se rechaza es lo que rompería el motor después: una
 * zona horaria que el runtime no conoce, o un conector inexistente.
 */
export const PUT = withCapability("agenda_edit_others", async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  const hoursProblem = weeklyHoursProblem(body.data.weeklyHours);
  if (hoursProblem) return apiError(422, "invalid_hours", hoursProblem);

  try {
    const settings = await upsertSettings(session.organizationId, {
      ...body.data,
      // `undefined` = no lo tocaron; `null` = lo vaciaron a propósito.
      meetingLink:
        body.data.meetingLink === undefined ? undefined : body.data.meetingLink,
    });
    return Response.json({ settings });
  } catch (err) {
    if (err instanceof CalendarSettingsError) {
      return apiError(422, "invalid_body", err.message);
    }
    throw err;
  }
});
