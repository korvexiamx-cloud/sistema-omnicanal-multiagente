import { apiError, withSuperAdmin } from "@/lib/api";
import { getClientStatementPdf } from "@/server/admin/statement";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Estado de cuenta / comprobante de pago del cliente, en PDF (solo súper-admin). */
export const GET = withSuperAdmin(async (admin, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const result = await getClientStatementPdf(id, admin.userId);
  if (!result) return apiError(404, "not_found", "Cliente no encontrado");
  return new Response(new Uint8Array(result.pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${result.filename}"`,
      "cache-control": "no-store",
    },
  });
});
