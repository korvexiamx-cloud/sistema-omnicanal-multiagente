import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getSettings } from "@/server/agenda/settings";

export function whenText(d: Date, timeZone: string): string {
  return d.toLocaleString("es-MX", { timeZone, dateStyle: "medium", timeStyle: "short" });
}

/** Datos legibles de una cita para la bitácora (a quién es, cuándo y de qué). Nunca lanza. */
export async function bookingAuditInfo(
  organizationId: string,
  bookingId: string
): Promise<{ contactId: string | null; when: string | null; service: string | null }> {
  const empty = { contactId: null, when: null, service: null };
  try {
    const db = getDb();
    const rows = await db
      .select({
        contactId: schema.booking.contactId,
        scheduledAt: schema.booking.scheduledAt,
        service: schema.booking.serviceName,
      })
      .from(schema.booking)
      .where(and(eq(schema.booking.organizationId, organizationId), eq(schema.booking.id, bookingId)))
      .limit(1);
    const r = rows[0];
    if (!r) return empty;
    const { timezone } = await getSettings(organizationId);
    return { contactId: r.contactId, when: whenText(r.scheduledAt, timezone), service: r.service };
  } catch {
    return empty;
  }
}
