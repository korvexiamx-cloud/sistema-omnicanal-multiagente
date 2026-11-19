import { withCapability } from "@/lib/api";
import { listAuditLog } from "@/server/audit/log";
import { parseAuditFilter } from "@/server/audit/params";

export const dynamic = "force-dynamic";

/** Bitácora de acciones sensibles de la organización — solo quien tenga el permiso de ver la bitácora. */
export const GET = withCapability("audit_view", async (session, req: Request) => {
  const entries = await listAuditLog(session.organizationId, 500, parseAuditFilter(new URL(req.url).searchParams));
  return Response.json({
    entries: entries.map((e) => ({
      id: e.id,
      actorName: e.actorName,
      actorEmail: e.actorEmail,
      action: e.action,
      entityType: e.entityType,
      entityId: e.entityId,
      entityLabel: e.entityLabel,
      metadata: e.metadata,
      createdAt: e.createdAt.toISOString(),
    })),
  });
});
