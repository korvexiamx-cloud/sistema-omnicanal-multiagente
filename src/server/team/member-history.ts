import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { summarizeMemberDocs, type MemberDoc, type MemberHistory } from "@/lib/member-history";

/**
 * Historial de un miembro del equipo: lo que cotizó y vendió (documentos del Facturador donde es el responsable),
 * lo que cobró registrando pagos manuales y los servicios que realizó (citas atendidas por su perfil de agenda).
 * Todo dentro de la organización y de un rango de fechas (por defecto, los últimos 90 días).
 */
export async function getMemberHistory(
  organizationId: string,
  userId: string,
  range: { from: Date; to: Date }
): Promise<MemberHistory> {
  const db = getDb();

  const docRows = await db
    .select({
      id: schema.invoice.id,
      number: schema.invoice.number,
      docType: schema.invoice.docType,
      status: schema.invoice.status,
      clientName: schema.invoice.clientName,
      currency: schema.invoice.currency,
      totalCents: schema.invoice.totalCents,
      issueDate: schema.invoice.issueDate,
    })
    .from(schema.invoice)
    .where(
      scoped(
        schema.invoice.organizationId,
        organizationId,
        eq(schema.invoice.responsibleUserId, userId),
        gte(schema.invoice.issueDate, range.from),
        lt(schema.invoice.issueDate, range.to)
      )
    )
    .orderBy(desc(schema.invoice.issueDate))
    .limit(500);

  const docs: MemberDoc[] = docRows.map((r) => ({
    id: r.id,
    number: r.number,
    docType: r.docType,
    status: r.status,
    clientName: r.clientName,
    currency: r.currency,
    totalCents: r.totalCents,
    issuedAt: r.issueDate.toISOString(),
  }));

  const manual = await db
    .select({
      currency: schema.manualPayment.currency,
      count: sql<number>`count(*)::int`,
      total: sql<number>`coalesce(sum(${schema.manualPayment.amountCents}), 0)::int`,
    })
    .from(schema.manualPayment)
    .where(
      scoped(
        schema.manualPayment.organizationId,
        organizationId,
        eq(schema.manualPayment.createdByUserId, userId),
        gte(schema.manualPayment.paidAt, range.from),
        lt(schema.manualPayment.paidAt, range.to)
      )
    )
    .groupBy(schema.manualPayment.currency);

  // Servicios realizados: citas atendidas (status «realizada») por el perfil de agenda de esta persona.
  const pro = await db
    .select({ id: schema.agendaProfessional.id })
    .from(schema.agendaProfessional)
    .where(scoped(schema.agendaProfessional.organizationId, organizationId, eq(schema.agendaProfessional.userId, userId)))
    .limit(1)
    .then((r) => r[0] ?? null);

  const services = pro
    ? await db
        .select({
          serviceName: schema.booking.serviceName,
          count: sql<number>`count(*)::int`,
        })
        .from(schema.booking)
        .where(
          scoped(
            schema.booking.organizationId,
            organizationId,
            eq(schema.booking.professionalId, pro.id),
            eq(schema.booking.kind, "session"),
            inArray(schema.booking.status, ["realizada"]),
            gte(schema.booking.scheduledAt, range.from),
            lt(schema.booking.scheduledAt, range.to)
          )
        )
        .groupBy(schema.booking.serviceName)
        .orderBy(desc(sql`count(*)`))
    : [];

  return {
    from: range.from.toISOString(),
    to: range.to.toISOString(),
    ...summarizeMemberDocs(docs),
    manualPayments: manual.map((m) => ({ currency: m.currency, count: m.count, totalCents: m.total })),
    services: services.map((s) => ({ name: s.serviceName ?? "Sin nombre", count: s.count })),
  };
}

/** Un miembro pertenece a la organización (para validar el «responsable» de un documento). */
export async function isOrgMember(organizationId: string, userId: string): Promise<boolean> {
  const rows = await getDb()
    .select({ id: schema.member.id })
    .from(schema.member)
    .where(and(eq(schema.member.organizationId, organizationId), eq(schema.member.userId, userId)))
    .limit(1);
  return rows.length > 0;
}
