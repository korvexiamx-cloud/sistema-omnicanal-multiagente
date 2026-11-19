import { z } from "zod";
import { parseBody, withSuperAdmin } from "@/lib/api";
import { updateClientBrandName } from "@/server/admin/clients";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({ name: z.string().trim().min(1).max(30) });

/** Fija el nombre de marca del cliente (el mismo de su Ajustes → Marca). */
export const PATCH = withSuperAdmin(async (_admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  await updateClientBrandName(id, body.data.name);
  return Response.json({ ok: true });
});
