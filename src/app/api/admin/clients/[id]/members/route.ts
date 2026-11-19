import { z } from "zod";
import { apiError, parseBody, withSuperAdmin } from "@/lib/api";
import { createClientMember, listClientMembers } from "@/server/admin/clients";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Cuentas internas (dueño y equipo) de un cliente, con su correo y si tienen acceso. */
export const GET = withSuperAdmin(async (_admin, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  return Response.json({ members: await listClientMembers(id) });
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(8).max(128),
  role: z.enum(["member", "admin"]).default("member"),
  ignoreLimit: z.boolean().optional(),
});

/** el operador crea una cuenta de equipo para el cliente (el cliente ya no las crea desde su CRM). */
export const POST = withSuperAdmin(async (_admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  const r = await createClientMember(id, { ...body.data, role: body.data.role ?? "member" });
  if (!r.ok) return apiError(r.status, r.status === 403 ? "user_limit_reached" : "invalid_member", r.message);
  return Response.json({ ok: true }, { status: 201 });
});
