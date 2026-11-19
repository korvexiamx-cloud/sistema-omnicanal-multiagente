import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { mcpDisabledResponse, mcpEnabled } from "@/server/mcp/flag";
import { deleteMcpServer, updateMcpServer } from "@/server/mcp/servers";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[\p{L}\p{N} _.-]+$/u)
    .optional(),
  url: z.string().trim().url().max(2000).optional(),
  /** Texto = reemplazar; null = quitar; ausente = conservar. */
  token: z.string().trim().max(2000).nullable().optional(),
  enabled: z.boolean().optional(),
  /** Herramientas que el agente puede usar (solo las que el servidor anuncia). */
  allowedTools: z.array(z.string().max(200)).max(100).optional(),
});

export const PATCH = withCapability("channels", async (session, req: Request, ctx: Ctx) => {
  if (!mcpEnabled()) return mcpDisabledResponse();
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  const server = await updateMcpServer(session.organizationId, id, body.data);
  if (!server) return apiError(404, "not_found", "Servidor no encontrado");
  return Response.json({ server });
});

export const DELETE = withCapability("channels", async (session, _req: Request, ctx: Ctx) => {
  if (!mcpEnabled()) return mcpDisabledResponse();
  const { id } = await ctx.params;
  if (!(await deleteMcpServer(session.organizationId, id))) {
    return apiError(404, "not_found", "Servidor no encontrado");
  }
  return Response.json({ ok: true });
});
