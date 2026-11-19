import { apiError, withCapability } from "@/lib/api";
import { mcpDisabledResponse, mcpEnabled } from "@/server/mcp/flag";
import { refreshMcpTools } from "@/server/mcp/servers";

export const dynamic = "force-dynamic";

/** Vuelve a preguntarle al servidor qué herramientas tiene (y guarda el resultado o el error). */
export const POST = withCapability("channels", async (session, _req: Request, ctx: { params: Promise<{ id: string }> }) => {
  if (!mcpEnabled()) return mcpDisabledResponse();
  const { id } = await ctx.params;
  const server = await refreshMcpTools(session.organizationId, id);
  if (!server) return apiError(404, "not_found", "Servidor no encontrado");
  return Response.json({ server });
});
