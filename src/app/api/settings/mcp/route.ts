import { z } from "zod";
import { apiError, parseBody, withCapability, withPage } from "@/lib/api";
import { mcpDisabledResponse, mcpEnabled } from "@/server/mcp/flag";
import { createMcpServer, listMcpServers } from "@/server/mcp/servers";

export const dynamic = "force-dynamic";

/** Ajustes → Automatizaciones → Servidores MCP. Sin la bandera `MCP` no existe (404). */
export const GET = withPage("settings-channels", async (session) => {
  if (!mcpEnabled()) return mcpDisabledResponse();
  return Response.json({ servers: await listMcpServers(session.organizationId) });
});

const postSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[\p{L}\p{N} _.-]+$/u, "Usa solo letras, números, espacios, guion y punto"),
  url: z.string().trim().url().max(2000),
  token: z.string().trim().max(2000).optional(),
});

export const POST = withCapability("channels", async (session, req: Request) => {
  if (!mcpEnabled()) return mcpDisabledResponse();
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;
  const result = await createMcpServer(session.organizationId, {
    name: body.data.name,
    url: body.data.url,
    token: body.data.token || null,
  });
  if (!result.ok) {
    return result.code === "limit"
      ? apiError(409, "limit", "Alcanzaste el máximo de servidores MCP")
      : apiError(409, "duplicate", "Ya tienes un servidor con ese nombre");
  }
  return Response.json({ server: result.server }, { status: 201 });
});
