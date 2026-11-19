import { withPage } from "@/lib/api";
import { listOrgPeople } from "@/server/team-chat/service";

export const dynamic = "force-dynamic";

/** Toda la gente de la empresa (foto, rol, en línea) para escribirles en privado, sin importar sus equipos. */
export const GET = withPage("team-chat", async (session) => {
  return Response.json({ people: await listOrgPeople(session.organizationId, session.userId) });
});
