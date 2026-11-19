import { withCapability } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { getLocationAgenda } from "@/server/agenda/location-agenda";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Agenda propia de una ubicación: cierres vigentes y próximas citas/reservas en ese lugar. */
export const GET = withCapability("agenda_edit_others", async (session, _req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  return Response.json(await getLocationAgenda(session.organizationId, id));
});
