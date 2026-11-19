import { z } from "zod";
import { parseBody, withSuperAdmin } from "@/lib/api";
import { setOrganizationModules } from "@/server/modules/runtime";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({ modules: z.array(z.string().min(1).max(60)).max(30) });

/** Enciende los módulos de este cliente (ids de `src/modules/`). Un id desconocido se rechaza sin guardar nada. */
export const PATCH = withSuperAdmin(async (_admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const res = await setOrganizationModules(id, body.data.modules);
  if (!res.ok) return Response.json({ error: "Módulos desconocidos", unknown: res.unknown }, { status: 400 });
  return Response.json({ ok: true, modules: res.modules });
});
