import { withPage } from "@/lib/api";
import { listRooms } from "@/server/team-chat/service";

export const dynamic = "force-dynamic";

/** Los equipos de la persona con su último mensaje y los no leídos (todos los roles). */
export const GET = withPage("team-chat", async (session) => {
  return Response.json(await listRooms(session.organizationId, session.userId));
});
