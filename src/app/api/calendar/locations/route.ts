import { z } from "zod";
import { weeklyHoursProblem } from "@/lib/time/slots";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { canAddOrganizationLocation, getOrganizationMaxLocations } from "@/server/admin/clients";
import { createLocation, listLocations } from "@/server/agenda/resources";

export const dynamic = "force-dynamic";

const intervalSchema = z.object({ start: z.string(), end: z.string() });

/** Sucursales (021) — negocios con más de una dirección. */
export const GET = withCapability("agenda_edit_others", async (session) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const [locations, maxLocations] = await Promise.all([
    listLocations(session.organizationId),
    getOrganizationMaxLocations(session.organizationId),
  ]);
  return Response.json({ locations, maxLocations });
});

const postSchema = z.object({
  name: z.string().trim().min(1).max(80),
  address: z.string().trim().max(200).nullish(),
  /** Horario propio; sin él usa el general del negocio. */
  weeklyHours: z.record(z.string(), z.array(intervalSchema)).nullish(),
});

export const POST = withCapability("agenda_edit_others", async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;
  const hoursProblem = weeklyHoursProblem(body.data.weeklyHours);
  if (hoursProblem) return apiError(422, "invalid_hours", hoursProblem);
  const limit = await canAddOrganizationLocation(session.organizationId);
  if (!limit.allowed) {
    return apiError(
      403,
      "location_limit_reached",
      `Tu plan permite hasta ${limit.maxLocations} sucursal(es) y ya tienes ${limit.currentCount}. Pide a tu proveedor que amplíe el plan para agregar más.`
    );
  }
  const created = await createLocation(session.organizationId, {
    name: body.data.name,
    address: body.data.address ?? null,
    weeklyHours: body.data.weeklyHours ?? undefined,
  });
  if (!created) return apiError(409, "duplicate", "Ya existe una ubicación con ese nombre");
  return Response.json({ location: created }, { status: 201 });
});
