import { desc, eq } from "drizzle-orm";
import { withCapability } from "@/lib/api";
import { toCsv } from "@/lib/csv";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { logAudit } from "@/server/audit/log";

export const dynamic = "force-dynamic";

/** Tope defensivo: una exportación sin límite puede tumbar el servidor (memoria) con un negocio grande. */
const MAX_ROWS = 50000;

/** Contactos del negocio en CSV (Excel). Solo propietario/admin. */
export const GET = withCapability("reports_view", async (session) => {
  const rows = await getDb()
    .select({
      name: schema.contact.name,
      phone: schema.contact.phone,
      channel: schema.contact.channel,
      stage: schema.pipelineStage.name,
      amountCents: schema.lead.amountCents,
      priority: schema.lead.priority,
      notes: schema.contact.notes,
      createdAt: schema.contact.createdAt,
    })
    .from(schema.contact)
    .leftJoin(schema.lead, eq(schema.lead.contactId, schema.contact.id))
    .leftJoin(schema.pipelineStage, eq(schema.pipelineStage.id, schema.lead.stageId))
    .where(scoped(schema.contact.organizationId, session.organizationId))
    .orderBy(desc(schema.contact.createdAt))
    .limit(MAX_ROWS + 1);

  const truncated = rows.length > MAX_ROWS;
  if (truncated) rows.length = MAX_ROWS;
  // Exportar todos los datos de clientes queda en la bitácora (quién y cuántos).
  await logAudit({
    organizationId: session.organizationId,
    actor: { userId: session.userId },
    action: "export.contacts",
    entityType: "export",
    metadata: { rows: rows.length, truncated },
  });

  const csv = toCsv(
    ["Nombre", "Teléfono", "Canal", "Etapa", "Monto", "Prioridad", "Notas", "Creado"],
    rows.map((r) => [
      r.name,
      r.phone,
      r.channel,
      r.stage,
      r.amountCents != null ? r.amountCents / 100 : null,
      r.priority,
      r.notes,
      r.createdAt,
    ])
  );
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="contactos.csv"',
      "cache-control": "no-store",
      ...(truncated ? { "x-export-truncated": String(MAX_ROWS) } : {}),
    },
  });
});
