import { apiError, withPage } from "@/lib/api";
import { CHAT_REF_TYPES, type ChatRefType } from "@/lib/team-chat";
import { getAccess } from "@/server/roles/service";
import { searchRefs } from "@/server/team-chat/refs";

export const dynamic = "force-dynamic";

/** Selector de referencias (Tarea, Ticket, Factura, Recibo): solo lo que el rol puede ver. */
export const GET = withPage("team-chat", async (session, req: Request) => {
  const url = new URL(req.url);
  const type = url.searchParams.get("type") as ChatRefType | null;
  if (!type || !CHAT_REF_TYPES.includes(type)) return apiError(422, "invalid_type", "Tipo de referencia inválido");
  const items = await searchRefs(session.organizationId, await getAccess(session), type, url.searchParams.get("q") ?? "");
  return Response.json({ items });
});
