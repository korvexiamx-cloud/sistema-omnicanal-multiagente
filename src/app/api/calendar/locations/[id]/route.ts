import { z } from "zod";
import { weeklyHoursProblem } from "@/lib/time/slots";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { featuresSchema, mapUrlSchema } from "@/lib/map-links";
import { MAX_CONCURRENT_LIMIT } from "@/lib/shared-place";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { deleteLocation, ResourceInUseError, updateLocation } from "@/server/agenda/resources";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const intervalSchema = z.object({ start: z.string(), end: z.string() });

const patchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  address: z.string().trim().max(200).nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  features: featuresSchema.optional(),
  capacity: z.number().int().min(1).max(100000).nullable().optional(),
  pricingNote: z.string().trim().max(1000).nullable().optional(),
  googleMapsUrl: mapUrlSchema("google"),
  appleMapsUrl: mapUrlSchema("apple"),
  bookable: z.boolean().optional(),
  /** Duraciones reservables en minutos (15 min a 12 h). */
  rentalMinutes: z.array(z.number().int().min(15).max(720)).min(1).max(8).optional(),
  rentalStepMinutes: z.number().int().refine((n) => [15, 30, 60, 90, 120].includes(n), "Elige 15, 30, 60, 90 o 120 minutos").optional(),
  hourlyPriceCents: z.number().int().min(0).max(100_000_000).nullable().optional(),
  priceCurrency: z.string().trim().length(3).regex(/^[A-Za-z]{3}$/).transform((c) => c.toUpperCase()).optional(),
  /** null = volver al horario general del negocio. */
  weeklyHours: z.record(z.string(), z.array(intervalSchema)).nullable().optional(),
  /** Atenciones al mismo tiempo (sillón, cabina…); null = sin límite. */
  maxConcurrent: z.number().int().min(1).max(MAX_CONCURRENT_LIMIT).nullable().optional(),
  active: z.boolean().optional(),
});

export const PATCH = withCapability("agenda_edit_others", async (session, req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  const hoursProblem = weeklyHoursProblem(body.data.weeklyHours);
  if (hoursProblem) return apiError(422, "invalid_hours", hoursProblem);
  const updated = await updateLocation(session.organizationId, id, body.data);
  if (!updated) return apiError(404, "not_found", "Ubicación no encontrada");
  return Response.json({ location: updated });
});

/** Los profesionales que tenía se quedan "sin sucursal" (locationId a NULL), no se borran. */
export const DELETE = withCapability("agenda_edit_others", async (session, _req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  try {
    if (!(await deleteLocation(session.organizationId, id))) {
      return apiError(404, "not_found", "Ubicación no encontrada");
    }
  } catch (err) {
    if (err instanceof ResourceInUseError) return apiError(409, "has_future_bookings", err.message);
    throw err;
  }
  return Response.json({ deleted: true });
});
