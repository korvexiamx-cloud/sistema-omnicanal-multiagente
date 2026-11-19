import { withCapability } from "@/lib/api";
import { auditToCsv } from "@/lib/audit-format";
import { listAuditLog } from "@/server/audit/log";
import { parseAuditFilter } from "@/server/audit/params";

export const dynamic = "force-dynamic";

const EXPORT_LIMIT = 10_000;

/** CSV de la bitácora con los mismos filtros de la pantalla (rango de fechas, categoría). */
export const GET = withCapability("audit_view", async (session, req: Request) => {
  const entries = await listAuditLog(session.organizationId, EXPORT_LIMIT, parseAuditFilter(new URL(req.url).searchParams));
  const csv = auditToCsv(entries.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })));
  const day = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="bitacora-${day}.csv"`,
      "cache-control": "no-store",
    },
  });
});
