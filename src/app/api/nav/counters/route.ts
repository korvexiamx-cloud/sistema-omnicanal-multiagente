import { withAuth } from "@/lib/api";
import { getNavCounters } from "@/server/nav/counters";
import { getAccess } from "@/server/roles/service";

export const dynamic = "force-dynamic";

/** Contadores del menú (Bandeja, Atiéndelo, Ayúdame, Chat de equipo, Tickets, Tareas, Comentarios) en una sola petición. */
export const GET = withAuth(async (session) => {
  return Response.json(await getNavCounters(session, await getAccess(session)));
});
