import { withPage } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { listLocations } from "@/server/agenda/resources";

export const dynamic = "force-dynamic";

/** Lugares que se reservan directamente (salones, salas…), para filtrar y crear reservas desde Citas. */
export const GET = withPage("bookings", async (session) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const places = (await listLocations(session.organizationId, { onlyActive: true }))
    .filter((l) => l.bookable)
    .map((l) => ({
      id: l.id,
      name: l.name,
      rentalMinutes: l.rentalMinutes,
      hourlyPriceCents: l.hourlyPriceCents,
      priceCurrency: l.priceCurrency,
    }));
  return Response.json({ places });
});
