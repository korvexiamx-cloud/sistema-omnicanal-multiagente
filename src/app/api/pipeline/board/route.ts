import { contactPhotoUrl } from "@/lib/contact-photo";
import { and, asc, eq, ne } from "drizzle-orm";
import { withPage } from "@/lib/api";
import { getAccess } from "@/server/roles/service";
import { pagosEnabled } from "@/server/payments/flag";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getBranding } from "@/server/branding";
import { getStageTotals } from "@/server/leads/totals";
import { currentConcepts } from "@/server/leads/items";
import { refreshLeadPriorities } from "@/server/leads/priority-refresh";

export const dynamic = "force-dynamic";

/** Datos completos del kanban: etapas ordenadas + tarjetas con su contacto. */
export const GET = withPage("pipeline", async (session) => {
  const db = getDb();
  // La prioridad es automática y depende del tiempo: se pone al día antes de pintar el tablero.
  await refreshLeadPriorities(session.organizationId);
  const concepts = await currentConcepts(session.organizationId);

  const stages = await db
    .select()
    .from(schema.pipelineStage)
    .where(scoped(schema.pipelineStage.organizationId, session.organizationId))
    .orderBy(asc(schema.pipelineStage.position))
    // La etapa STAFF que los negocios anteriores todavía conservan no se muestra: el equipo no es pipeline.
    .then((rows) => rows.filter((s) => !s.isStaff));
  const visibleStageIds = new Set(stages.map((s) => s.id));

  const leads = await db
    .select({
      lead: schema.lead,
      contact: schema.contact,
      conversationId: schema.conversation.id,
    })
    .from(schema.lead)
    .innerJoin(schema.contact, eq(schema.lead.contactId, schema.contact.id))
    .leftJoin(
      schema.conversation,
      and(
        eq(schema.conversation.contactId, schema.contact.id),
        eq(schema.conversation.isTest, false)
      )
    )
    .where(scoped(schema.lead.organizationId, session.organizationId))
    .orderBy(asc(schema.lead.position))
    .then((rows) => rows.filter((r) => visibleStageIds.has(r.lead.stageId)));

  // Estado del último cobro de cada trato, para verlo en la tarjeta. Solo lo
  // ve quien administra (son datos financieros, como la pantalla de Pagos).
  const paymentByLead = new Map<string, "created" | "paid">();
  if (pagosEnabled() && (await getAccess(session)).pages.has("payments")) {
    const links = await db
      .select({
        leadId: schema.paymentLink.leadId,
        status: schema.paymentLink.status,
      })
      .from(schema.paymentLink)
      .where(
        scoped(
          schema.paymentLink.organizationId,
          session.organizationId,
          ne(schema.paymentLink.status, "cancelled")
        )
      )
      .orderBy(asc(schema.paymentLink.createdAt));
    // Ordenados del más viejo al más nuevo: gana el último, salvo que ya haya
    // uno pagado (pagado pesa más que pendiente).
    for (const l of links) {
      if (l.status === "cancelled") continue;
      if (paymentByLead.get(l.leadId) === "paid") continue;
      paymentByLead.set(l.leadId, l.status);
    }
  }

  // La moneda del negocio viaja con el tablero: el cliente suma sus columnas y
  // necesita saber cuál es la única sumable, sin adivinarla ni pedirla aparte.
  const { currency } = await getBranding(session.organizationId);
  // Totales por columna: una consulta agregada en el servidor (misma fuente que el dashboard).
  const totals = await getStageTotals(session.organizationId, currency);

  return Response.json({
    currency,
    totals,
    stages: stages.map((s) => ({
      id: s.id,
      name: s.name,
      position: s.position,
      kind: s.kind,
    })),
    leads: leads.map((r) => ({
      id: r.lead.id,
      stageId: r.lead.stageId,
      position: r.lead.position,
      lastActivityAt: r.lead.lastActivityAt?.toISOString() ?? null,
      amountCents: r.lead.amountCents,
      currency: r.lead.currency,
      priority: r.lead.priority,
      /** Lo que el cliente quiere/compró (concepto del Catálogo); null si aún no hay historial. */
      concept: concepts.get(r.lead.contactId) ?? null,
      paymentStatus: paymentByLead.get(r.lead.id) ?? null,
      contact: {
        id: r.contact.id,
        name: r.contact.name,
        phone: r.contact.phone,
        photoUrl: contactPhotoUrl(r.contact),
      },
      conversationId: r.conversationId,
    })),
  });
});
