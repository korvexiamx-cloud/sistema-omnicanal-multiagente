import { apiError, withCapability } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { readUploadBody } from "@/server/catalog/media";
import {
  addLocationMedia,
  listLocationMedia,
  locationExists,
  MediaError,
  prepareMedia,
  toLocationMediaDto,
} from "@/server/agenda/location-media";

export const dynamic = "force-dynamic";
// Comprimir un video pesado puede tardar.
export const maxDuration = 300;

type Params = { params: Promise<{ id: string }> };

/** Fotos y videos de la ubicación, en orden. */
export const GET = withCapability("agenda_edit_others", async (session, _req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  if (!(await locationExists(session.organizationId, id))) return apiError(404, "not_found", "Ubicación no encontrada");
  const rows = await listLocationMedia(session.organizationId, id);
  return Response.json({ media: rows.map((r) => toLocationMediaDto(id, r)) });
});

/** Agrega una foto o un video (cuerpo crudo; el tipo sale de los BYTES y el video se comprime). */
export const POST = withCapability("agenda_edit_others", async (session, req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  if (!(await locationExists(session.organizationId, id))) return apiError(404, "not_found", "Ubicación no encontrada");
  try {
    const file = await prepareMedia(await readUploadBody(req));
    const row = await addLocationMedia(session.organizationId, id, file);
    return Response.json({ media: toLocationMediaDto(id, row) }, { status: 201 });
  } catch (err) {
    if (err instanceof MediaError) return apiError(err.status, err.code, err.message);
    throw err;
  }
});
