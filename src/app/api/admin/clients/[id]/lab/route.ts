import { z } from "zod";
import { parseBody, withSuperAdmin } from "@/lib/api";
import { updateClientLab } from "@/server/admin/clients";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({ enabled: z.boolean() });

/** Enciende o apaga el Laboratorio de este cliente. */
export const PATCH = withSuperAdmin(async (_admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  await updateClientLab(id, body.data.enabled);
  return Response.json({ ok: true });
});
