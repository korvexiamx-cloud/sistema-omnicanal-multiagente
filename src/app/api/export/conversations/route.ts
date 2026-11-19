import { asc, eq } from "drizzle-orm";
import { withCapability } from "@/lib/api";
import { toCsv } from "@/lib/csv";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { logAudit } from "@/server/audit/log";

export const dynamic = "force-dynamic";

/** Tope defensivo: una exportación sin límite puede tumbar el servidor (memoria) con un negocio grande. */
const MAX_ROWS = 200000;

/** Conversaciones (un mensaje por fila) en CSV. Excluye las de prueba. Solo propietario/admin. */
export const GET = withCapability("reports_view", async (session) => {
  const rows = await getDb()
    .select({
      contact: schema.contact.name,
      phone: schema.contact.phone,
      channel: schema.contact.channel,
      direction: schema.message.direction,
      type: schema.message.type,
      text: schema.message.text,
      at: schema.message.createdAt,
    })
    .from(schema.message)
    .innerJoin(schema.conversation, eq(schema.conversation.id, schema.message.conversationId))
    .innerJoin(schema.contact, eq(schema.contact.id, schema.conversation.contactId))
    .where(
      scoped(
        schema.message.organizationId,
        session.organizationId,
        eq(schema.conversation.isTest, false)
      )
    )
    .orderBy(asc(schema.contact.name), asc(schema.message.createdAt))
    .limit(MAX_ROWS + 1);

  const truncated = rows.length > MAX_ROWS;
  if (truncated) rows.length = MAX_ROWS;
  // Exportar todos los datos de clientes queda en la bitácora (quién y cuántos).
  await logAudit({
    organizationId: session.organizationId,
    actor: { userId: session.userId },
    action: "export.conversations",
    entityType: "export",
    metadata: { rows: rows.length, truncated },
  });

  const csv = toCsv(
    ["Contacto", "Teléfono", "Canal", "Dirección", "Tipo", "Mensaje", "Fecha"],
    rows.map((r) => [
      r.contact,
      r.phone,
      r.channel,
      r.direction === "in" ? "Cliente" : "Negocio",
      r.type,
      r.text,
      r.at,
    ])
  );
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="conversaciones.csv"',
      "cache-control": "no-store",
      ...(truncated ? { "x-export-truncated": String(MAX_ROWS) } : {}),
    },
  });
});
