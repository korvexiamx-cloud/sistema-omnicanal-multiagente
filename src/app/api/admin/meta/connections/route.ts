import { withSuperAdmin } from "@/lib/api";
import { listConnections, summarizeConnections } from "@/server/admin/connections";

export const dynamic = "force-dynamic";

/** Conexiones de WhatsApp, Messenger e Instagram de cada negocio de la instancia. Sin tokens ni secretos. */
export const GET = withSuperAdmin(async () => {
  const connections = await listConnections();
  return Response.json({ summary: summarizeConnections(connections), connections });
});
