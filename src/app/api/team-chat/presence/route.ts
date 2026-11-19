import { withAuth } from "@/lib/api";
import { touchPresence } from "@/server/team-chat/service";

export const dynamic = "force-dynamic";

/** Latido (cada minuto) de quien tiene la app abierta: alimenta «en línea» del chat de equipo. */
export const POST = withAuth(async (session) => {
  await touchPresence(session.organizationId, session.userId);
  return Response.json({ ok: true });
});
