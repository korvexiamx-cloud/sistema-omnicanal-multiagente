import { z } from "zod";
import { apiError, parseBody, withPage } from "@/lib/api";
import { getOrCreateDirectRoom } from "@/server/team-chat/service";

export const dynamic = "force-dynamic";

const schema = z.object({ userId: z.string().min(1) });

/** Abre (o crea la primera vez) el mensaje privado con otra persona de la empresa; devuelve el id de la sala. */
export const POST = withPage("team-chat", async (session, req: Request) => {
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  const teamId = await getOrCreateDirectRoom(session.organizationId, session.userId, body.data.userId);
  if (!teamId) return apiError(404, "not_found", "Esa persona no pertenece a tu empresa");
  return Response.json({ teamId });
});
