import { z } from "zod";
import { apiError, parseBody, withSuperAdmin } from "@/lib/api";
import { updateClientMember } from "@/server/admin/clients";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; userId: string }> };

const bodySchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254).optional(),
    disabled: z.boolean().optional(),
  })
  .refine((b) => b.email !== undefined || b.disabled !== undefined, { message: "Nada que cambiar" });

/** Cambia el correo o activa/desactiva el acceso de una cuenta del cliente. */
export const PATCH = withSuperAdmin(async (_admin, req: Request, ctx: Params) => {
  const { id, userId } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const r = await updateClientMember(id, userId, body.data);
  if (!r.ok) return apiError(422, "invalid_member", r.message);
  return Response.json({ ok: true });
});
