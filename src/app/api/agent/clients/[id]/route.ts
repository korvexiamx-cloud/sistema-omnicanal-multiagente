import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { CLIENT_NOTES_MAX } from "@/lib/client-registry";
import { deleteClient } from "@/server/clients/verify";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  telegramId: z.string().trim().max(80).nullable().optional(),
  messengerId: z.string().trim().max(80).nullable().optional(),
  instagramId: z.string().trim().max(80).nullable().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  notes: z.string().trim().max(CLIENT_NOTES_MAX).nullable().optional(),
});

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = withCapability("agent_catalog", async (session, req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  const patch = Object.fromEntries(Object.entries(body.data).map(([k, v]) => [k, v === "" ? null : v]));
  if (Object.keys(patch).length === 0) return Response.json({ ok: true });
  const t = schema.agentClient;
  const r = await getDb()
    .update(t)
    .set(patch)
    .where(and(scoped(t.organizationId, session.organizationId), eq(t.id, id)))
    .returning({ id: t.id });
  if (r.length === 0) return apiError(404, "not_found", "Cliente no encontrado");
  return Response.json({ ok: true });
});

export const DELETE = withCapability("agent_catalog", async (session, _req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  if (!(await deleteClient(session.organizationId, id))) return apiError(404, "not_found", "Cliente no encontrado");
  return Response.json({ ok: true });
});
