import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { validateHours } from "@/lib/pro-agenda";
import { MAX_CONCURRENT_LIMIT } from "@/lib/shared-place";
import { canEditProfessionalAgenda } from "@/server/agenda/access";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { findHourConflicts, getProAgendaView, getProfessionalById } from "@/server/agenda/pro-agenda";
import { listProfessionals, listServices, updateProfessional, updateService } from "@/server/agenda/resources";
import { ensureMemberProfiles } from "@/server/agenda/resources";
import { LIMITS } from "@/server/agenda/settings";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ userId: string }> };

const intervalSchema = z.object({ start: z.string(), end: z.string() });

const patchSchema = z.object({
  /** null = volver al horario heredado (ubicación o general). */
  weeklyHours: z.record(z.string(), z.array(intervalSchema)).nullable().optional(),
  locationId: z.string().min(1).nullable().optional(),
  /** Lugares de su ubicación que puede usar (sillón 1, 2…); null o vacío = cualquiera. */
  placeNumbers: z.array(z.number().int().min(1).max(MAX_CONCURRENT_LIMIT)).max(MAX_CONCURRENT_LIMIT).nullable().optional(),
  /** Servicios que atiende: la lista COMPLETA de ids. */
  serviceIds: z.array(z.string()).optional(),
  active: z.boolean().optional(),
  /** Reglas propias de la persona; null = usar las del negocio. */
  bufferMinutes: z.number().int().min(LIMITS.bufferMinutes.min).max(LIMITS.bufferMinutes.max).nullable().optional(),
  minNoticeMinutes: z.number().int().min(LIMITS.minNoticeMinutes.min).max(LIMITS.minNoticeMinutes.max).nullable().optional(),
  maxDaysAhead: z.number().int().min(LIMITS.maxDaysAhead.min).max(LIMITS.maxDaysAhead.max).nullable().optional(),
  /** true = guardar aunque haya citas que queden fuera del nuevo horario (no se borran). */
  confirm: z.boolean().optional(),
});

async function resolvePro(orgId: string, userId: string) {
  await ensureMemberProfiles(orgId);
  const pros = await listProfessionals(orgId);
  return pros.find((p) => p.userId === userId) ?? null;
}

/**
 * Agenda de una persona desde su perfil. Lee y escribe los MISMOS datos que
 * Ajustes → Agenda (no hay fuente paralela). Cada quien la suya; propietario y
 * administradores la de todos.
 */
export const GET = withAuth(async (session, _req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { userId } = await ctx.params;
  const pro = await resolvePro(session.organizationId, userId);
  if (!pro) return apiError(404, "not_found", "Miembro no encontrado");
  return Response.json({
    ...(await getProAgendaView(session.organizationId, pro)),
    canEdit: await canEditProfessionalAgenda(session, pro.id),
  });
});

export const PATCH = withAuth(async (session, req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { userId } = await ctx.params;
  const pro = await resolvePro(session.organizationId, userId);
  if (!pro) return apiError(404, "not_found", "Miembro no encontrado");
  if (!(await canEditProfessionalAgenda(session, pro.id))) {
    return apiError(403, "forbidden", "Solo puedes editar tu propia agenda.");
  }
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  const { weeklyHours, locationId, placeNumbers, serviceIds, active, confirm, bufferMinutes, minNoticeMinutes, maxDaysAhead } = body.data;

  if (weeklyHours) {
    const problem = validateHours(weeklyHours);
    if (problem) return apiError(422, "invalid_hours", problem);
  }

  // Las citas ya agendadas se respetan: si el cambio deja alguna fuera de horario, se avisa y se pide confirmar.
  if ((weeklyHours !== undefined || locationId !== undefined) && !confirm) {
    const conflicts = await findHourConflicts(session.organizationId, pro, {
      weeklyHours: weeklyHours as never,
      locationId,
    });
    if (conflicts.length > 0) {
      return Response.json(
        {
          error: {
            code: "booking_conflicts",
            message: `Este cambio deja ${conflicts.length} cita(s) fuera de horario. Las citas no se borran; confirma para guardar.`,
          },
          conflicts,
        },
        { status: 409 }
      );
    }
  }

  if (
    weeklyHours !== undefined ||
    locationId !== undefined ||
    placeNumbers !== undefined ||
    active !== undefined ||
    bufferMinutes !== undefined ||
    minNoticeMinutes !== undefined ||
    maxDaysAhead !== undefined
  ) {
    await updateProfessional(session.organizationId, pro.id, {
      ...(bufferMinutes !== undefined ? { bufferMinutes } : {}),
      ...(minNoticeMinutes !== undefined ? { minNoticeMinutes } : {}),
      ...(maxDaysAhead !== undefined ? { maxDaysAhead } : {}),
      ...(weeklyHours !== undefined ? { weeklyHours } : {}),
      ...(locationId !== undefined ? { locationId } : {}),
      ...(placeNumbers !== undefined ? { placeNumbers } : {}),
      ...(active !== undefined ? { active } : {}),
    });
  }

  if (serviceIds) {
    const all = await listProfessionals(session.organizationId);
    const allIds = all.map((p) => p.id);
    for (const s of await listServices(session.organizationId)) {
      const has = s.professionalIds.length === 0 || s.professionalIds.includes(pro.id);
      const want = serviceIds.includes(s.id);
      if (has === want) continue;
      // Lista vacía = lo hace cualquiera; al quitar a uno se lista explícitamente al resto (igual que Ajustes → Agenda).
      const current = s.professionalIds.length === 0 ? allIds : s.professionalIds;
      const next = want ? [...new Set([...current, pro.id])] : current.filter((i) => i !== pro.id);
      await updateService(session.organizationId, s.id, {
        professionalIds: next.length === allIds.length ? [] : next,
      });
    }
  }

  const fresh = await getProfessionalById(session.organizationId, pro.id);
  if (!fresh) return apiError(404, "not_found", "Miembro no encontrado");
  return Response.json({ ...(await getProAgendaView(session.organizationId, fresh)), canEdit: true });
});
