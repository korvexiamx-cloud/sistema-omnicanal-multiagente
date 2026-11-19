import { z } from "zod";
import { weeklyHoursProblem } from "@/lib/time/slots";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { findHourConflicts, getProfessionalById } from "@/server/agenda/pro-agenda";
import { deleteProfessional, ResourceInUseError, updateProfessional } from "@/server/agenda/resources";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const intervalSchema = z.object({ start: z.string(), end: z.string() });

const patchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  userId: z.string().min(1).nullable().optional(),
  /** 021 — null = quitarlo de su sucursal. */
  locationId: z.string().min(1).nullable().optional(),
  /** null = volver al horario general del negocio. */
  weeklyHours: z.record(z.string(), z.array(intervalSchema)).nullable().optional(),
  specialty: z.string().max(120).nullable().optional(),
  bio: z.string().max(600).nullable().optional(),
  telegramId: z.string().max(80).nullable().optional(),
  messengerId: z.string().max(80).nullable().optional(),
  instagramId: z.string().max(80).nullable().optional(),
  phone: z.string().max(30).nullable().optional(),
  /** 020 — instrucciones propias del modo staff para esta persona. */
  staffPrompt: z.string().max(2000).nullable().optional(),
  /** Imagen ya recortada por el navegador (data URL JPEG/PNG/WebP) o https. */
  photoUrl: z
    .string()
    .max(120_000)
    .regex(/^(data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+|https:\/\/\S+|)$/)
    .nullable()
    .optional(),
  active: z.boolean().optional(),
  /** true = guardar el cambio de horario aunque deje citas fuera (no se borran). */
  confirm: z.boolean().optional(),
});

export const PATCH = withCapability("agenda_edit_others", async (session, req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  const { confirm, ...patch } = body.data;
  const hoursProblem = weeklyHoursProblem(patch.weeklyHours);
  if (hoursProblem) return apiError(422, "invalid_hours", hoursProblem);
  // Las citas ya agendadas se respetan: si el cambio deja alguna fuera de horario se avisa y se pide confirmar.
  if ((patch.weeklyHours !== undefined || patch.locationId !== undefined) && !confirm) {
    const pro = await getProfessionalById(session.organizationId, id);
    if (pro) {
      const conflicts = await findHourConflicts(session.organizationId, pro, {
        weeklyHours: patch.weeklyHours as never,
        locationId: patch.locationId,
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
  }
  const updated = await updateProfessional(session.organizationId, id, patch);
  if (!updated) return apiError(404, "not_found", "Profesional no encontrado");
  return Response.json({ professional: updated });
});

/** Sus citas pasadas se conservan (queda "sin profesional"); las futuras hay que reasignarlas a mano. */
export const DELETE = withCapability("agenda_edit_others", async (session, _req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  try {
    if (!(await deleteProfessional(session.organizationId, id))) {
      return apiError(404, "not_found", "Profesional no encontrado");
    }
  } catch (err) {
    if (err instanceof ResourceInUseError) return apiError(409, "has_future_bookings", err.message);
    throw err;
  }
  return Response.json({ deleted: true });
});
