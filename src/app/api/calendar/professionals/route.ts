import { z } from "zod";
import { weeklyHoursProblem } from "@/lib/time/slots";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { effectiveWeeklyHours } from "@/server/agenda/availability";
import { createProfessional, ensureMemberProfiles, listLocations, listProfessionals } from "@/server/agenda/resources";
import { getSettings } from "@/server/agenda/settings";

export const dynamic = "force-dynamic";

const intervalSchema = z.object({ start: z.string(), end: z.string() });

/** Profesionales de la agenda (quién atiende). */
export const GET = withCapability("agenda_edit_others", async (session) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  await ensureMemberProfiles(session.organizationId);
  const [pros, locations, settings] = await Promise.all([
    listProfessionals(session.organizationId),
    listLocations(session.organizationId),
    getSettings(session.organizationId),
  ]);
  const locationsById = new Map(locations.map((l) => [l.id, l] as const));
  // `workingHours`: las horas en que de verdad atiende (su horario ∩ el de su lugar, o el del negocio):
  // el calendario las sombrea para distinguir la región activa.
  return Response.json({
    // Descanso general del negocio: el de las citas sin persona asignada.
    defaultRestMinutes: settings.bufferMinutes,
    // `restMinutes`: el descanso entre citas que de verdad se aplica a esa persona (el suyo o, si no tiene, el del negocio).
    professionals: pros.map((p) => ({
      ...p,
      workingHours: effectiveWeeklyHours(p, locationsById, settings),
      restMinutes: p.bufferMinutes ?? settings.bufferMinutes,
    })),
  });
});

const postSchema = z.object({
  name: z.string().trim().min(1).max(80),
  userId: z.string().min(1).nullish(),
  /** Horario propio; sin él usa el general del negocio. */
  weeklyHours: z.record(z.string(), z.array(intervalSchema)).nullish(),
});

export const POST = withCapability("agenda_edit_others", async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;
  const hoursProblem = weeklyHoursProblem(body.data.weeklyHours);
  if (hoursProblem) return apiError(422, "invalid_hours", hoursProblem);
  const created = await createProfessional(session.organizationId, {
    name: body.data.name,
    userId: body.data.userId ?? null,
    weeklyHours: body.data.weeklyHours ?? undefined,
  });
  if (!created) return apiError(409, "duplicate", "Ya existe un profesional con ese nombre");
  return Response.json({ professional: created }, { status: 201 });
});
