import { withCapability } from "@/lib/api";
import { catalogDisabledResponse, catalogEnabled } from "@/server/catalog/flag";
import { listSendableItems } from "@/server/catalog/manual-send";

export const dynamic = "force-dynamic";

/** Artículos del Catálogo que se pueden mandar a mano desde la Bandeja (basta el permiso de contestar mensajes). */
export const GET = withCapability("messages", async (session) => {
  if (!catalogEnabled()) return catalogDisabledResponse();
  return Response.json({ items: await listSendableItems(session.organizationId) });
});
