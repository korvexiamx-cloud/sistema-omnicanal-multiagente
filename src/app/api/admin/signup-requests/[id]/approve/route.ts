import { apiError, withSuperAdmin } from "@/lib/api";
import { approveSignupRequest } from "@/server/signup/service";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Aprueba la solicitud y devuelve el enlace de activación (única vez que se ve; solo se guarda su hash). Quién la
 * aprobó y cuándo queda en la propia solicitud (`reviewed_by` / `reviewed_at`): la bitácora general exige una
 * organización y la solicitud todavía no tiene una.
 */
export const POST = withSuperAdmin(async (admin, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const res = await approveSignupRequest(id, admin.email);
  if (!res.ok) return apiError(res.code === "not_found" ? 404 : 409, res.code, res.message);
  return Response.json({
    ok: true,
    activationUrl: res.activationUrl,
    emailed: res.emailed,
    expiresAt: res.expiresAt,
  });
});
