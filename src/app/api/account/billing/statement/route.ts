import { apiError, withManager } from "@/lib/api";
import { getClientStatementPdf } from "@/server/admin/statement";

export const dynamic = "force-dynamic";

/** Estado de cuenta / comprobante de pagos del propio negocio, en PDF. */
export const GET = withManager(
  async (session) => {
    const result = await getClientStatementPdf(session.organizationId, session.userId);
    if (!result) return apiError(404, "not_found", "Organización no encontrada");
    return new Response(new Uint8Array(result.pdf), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="${result.filename}"`,
        "cache-control": "no-store",
      },
    });
  },
  { allowLocked: true }
);
