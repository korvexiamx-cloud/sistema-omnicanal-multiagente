import { and, asc, count, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { addDaysISO, partsInTz, zonedWallClockToUtc } from "@/lib/time/slots";
import { pickTagFromText } from "@/lib/staff-config";
import { activeOfferCents } from "@/lib/catalog-offer";
import { getSettings } from "@/server/agenda/settings";
import { listBookings } from "@/server/agenda/queries";
import { renderCatalog } from "@/server/ai/prompts";

/**
 * 020 — Datos de solo lectura para el modo staff. Cada función devuelve
 * texto ya renderizado, listo para el prompt — mismo patrón que
 * `renderKb`/`renderCatalog`: el modelo lee prosa, no JSON, y NUNCA inventa
 * lo que no está aquí porque no hay acciones de escritura en este modo.
 */

export async function todayBookingsText(organizationId: string): Promise<string> {
  const settings = await getSettings(organizationId);
  const today = partsInTz(new Date().toISOString(), settings.timezone).date;
  const all = await listBookings(organizationId);
  const todays = all.filter((b) => b.date === today && b.status !== "cancelada" && !b.isTest);
  if (todays.length === 0) return "(sin citas para hoy)";
  return todays
    .sort((a, b) => a.time.localeCompare(b.time))
    .map((b) => {
      const who = b.contact?.name ?? "sin contacto";
      const con = b.professional ? ` con ${b.professional.name}` : "";
      const que = b.serviceName ? ` — ${b.serviceName}` : "";
      const estado = b.status === "realizada" ? " (realizada)" : b.status === "no_show" ? " (no se presentó)" : "";
      return `${b.time} ${who}${con}${que}${estado}`;
    })
    .join("\n");
}

const NEW_LEADS_LIMIT = 10;
/** Recientes = últimas 24 h — "clientes nuevos" para alguien que pregunta ahora. */
const NEW_LEADS_WINDOW_MS = 24 * 60 * 60 * 1000;

export async function newLeadsText(organizationId: string): Promise<string> {
  const db = getDb();
  const since = new Date(Date.now() - NEW_LEADS_WINDOW_MS);
  const rows = await db
    .select({
      contactName: schema.contact.name,
      stageName: schema.pipelineStage.name,
      createdAt: schema.lead.createdAt,
    })
    .from(schema.lead)
    .innerJoin(schema.contact, eq(schema.lead.contactId, schema.contact.id))
    .innerJoin(schema.pipelineStage, eq(schema.lead.stageId, schema.pipelineStage.id))
    .where(scoped(schema.lead.organizationId, organizationId, gte(schema.lead.createdAt, since)))
    .orderBy(desc(schema.lead.createdAt))
    .limit(NEW_LEADS_LIMIT);
  if (rows.length === 0) return "(sin clientes nuevos en las últimas 24 h)";
  return rows
    .map((r) => `${r.contactName} — etapa "${r.stageName}" (${r.createdAt.toLocaleString("es-MX")})`)
    .join("\n");
}

/** "Clientes activos" = leads que ya llegaron a una etapa "ganada" (kind = won). */
export async function activeClientsCount(organizationId: string): Promise<number> {
  const db = getDb();
  const rows = await db
    .select({ id: schema.lead.id })
    .from(schema.lead)
    .innerJoin(schema.pipelineStage, eq(schema.lead.stageId, schema.pipelineStage.id))
    .where(scoped(schema.lead.organizationId, organizationId, eq(schema.pipelineStage.kind, "won")));
  return rows.length;
}

export async function catalogText(organizationId: string): Promise<string> {
  const db = getDb();
  const items = await db
    .select()
    .from(schema.catalogItem)
    .where(scoped(schema.catalogItem.organizationId, organizationId))
    .orderBy(schema.catalogItem.createdAt);
  // El modelo del staff no necesita (ni debe mostrar) los ids internos de los artículos.
  return renderCatalog(items).replace(/ \(id: [^)]*\)/g, "");
}

/* ───────── Datos estructurados para el modo staff por casillas (ver `lib/staff-config.ts`) ───────── */

/** Citas (no canceladas, no de prueba, no bloqueos) de un día: `offsetDays` 0 = hoy, 1 = mañana. */
export async function bookingLinesForDay(
  organizationId: string,
  offsetDays: number,
  professionalId?: string
): Promise<{ date: string; lines: string[] }> {
  const settings = await getSettings(organizationId);
  const date = addDaysISO(partsInTz(new Date().toISOString(), settings.timezone).date, offsetDays);
  const all = await listBookings(organizationId);
  const rows = all
    .filter(
      (b) =>
        b.date === date &&
        b.kind === "session" &&
        b.status !== "cancelada" &&
        !b.isTest &&
        (!professionalId || b.professional?.id === professionalId)
    )
    .sort((a, b) => a.time.localeCompare(b.time));
  const lines = rows.map((b) => {
    const who = b.contact?.name || "sin contacto";
    const con = !professionalId && b.professional ? ` con ${b.professional.name}` : "";
    const que = b.serviceName ? ` — ${b.serviceName}` : "";
    const estado = b.status === "realizada" ? " (realizada)" : b.status === "no_show" ? " (no se presentó)" : "";
    return `${b.time} ${who}${con}${que}${estado}`;
  });
  return { date, lines };
}

export async function newLeadLines(organizationId: string): Promise<string[]> {
  const rows = await getDb()
    .select({ contactName: schema.contact.name, stageName: schema.pipelineStage.name })
    .from(schema.lead)
    .innerJoin(schema.contact, eq(schema.lead.contactId, schema.contact.id))
    .innerJoin(schema.pipelineStage, eq(schema.lead.stageId, schema.pipelineStage.id))
    .where(scoped(schema.lead.organizationId, organizationId, gte(schema.lead.createdAt, new Date(Date.now() - NEW_LEADS_WINDOW_MS))))
    .orderBy(desc(schema.lead.createdAt))
    .limit(NEW_LEADS_LIMIT);
  return rows.map((r) => `${r.contactName} — etapa «${r.stageName}»`);
}

/** Catálogo activo con su precio tal cual está capturado (oferta si hay una vigente). */
export async function catalogLines(organizationId: string): Promise<string[]> {
  const items = await getDb()
    .select()
    .from(schema.catalogItem)
    .where(scoped(schema.catalogItem.organizationId, organizationId))
    .orderBy(schema.catalogItem.createdAt);
  return items
    .filter((i) => i.available && i.stock !== 0)
    .slice(0, 40)
    .map((i) => {
      const cents = activeOfferCents(i) ?? i.priceCents;
      const price =
        typeof cents === "number" && cents > 0
          ? ` — ${(cents / 100).toLocaleString("es-MX", { style: "currency", currency: i.currency || "MXN" })}`
          : "";
      return `${i.name}${price}`;
    });
}

/* ───────── Más consultas del modo staff: pendientes del día a día ───────── */

const STAFF_LIST_LIMIT = 10;

/** Chats donde el último mensaje es del cliente y nadie contestó: los más antiguos primero. */
export async function unansweredLines(organizationId: string): Promise<{ lines: string[]; total: number }> {
  const c = schema.conversation;
  const cond = scoped(
    c.organizationId,
    organizationId,
    eq(c.isTest, false),
    sql`${c.lastInboundAt} is not null`,
    sql`(${c.lastOutboundAt} is null or ${c.lastInboundAt} > ${c.lastOutboundAt})`
  );
  const db = getDb();
  const [rows, totals] = await Promise.all([
    db
      .select({ name: schema.contact.name, channel: c.channel, at: c.lastInboundAt })
      .from(c)
      .innerJoin(schema.contact, eq(schema.contact.id, c.contactId))
      .where(cond)
      .orderBy(asc(c.lastInboundAt))
      .limit(STAFF_LIST_LIMIT),
    db.select({ n: count() }).from(c).where(cond),
  ]);
  const now = Date.now();
  const lines = rows.map((r) => {
    const mins = r.at ? Math.max(0, Math.round((now - r.at.getTime()) / 60000)) : 0;
    const wait = mins < 60 ? `${mins} min` : mins < 1440 ? `${Math.round(mins / 60)} h` : `${Math.round(mins / 1440)} d`;
    return `${r.name || "Sin nombre"} (${r.channel}) — espera ${wait}`;
  });
  return { lines, total: Number(totals[0]?.n ?? 0) };
}

/** Links de cobro enviados y todavía sin pagar. */
export async function pendingChargeLines(organizationId: string): Promise<{ lines: string[]; total: number }> {
  const l = schema.paymentLink;
  const cond = scoped(l.organizationId, organizationId, eq(l.status, "created"));
  const db = getDb();
  const [rows, totals] = await Promise.all([
    db
      .select({ name: schema.contact.name, cents: l.amountCents, currency: l.currency })
      .from(l)
      .leftJoin(schema.conversation, eq(schema.conversation.id, l.conversationId))
      .leftJoin(schema.contact, eq(schema.contact.id, schema.conversation.contactId))
      .where(cond)
      .orderBy(desc(l.createdAt))
      .limit(STAFF_LIST_LIMIT),
    db.select({ n: count() }).from(l).where(cond),
  ]);
  const lines = rows.map((r) => {
    const money = (r.cents / 100).toLocaleString("es-MX", { style: "currency", currency: r.currency || "MXN" });
    return `${r.name || "Cliente"} — ${money}`;
  });
  return { lines, total: Number(totals[0]?.n ?? 0) };
}

/** Tareas pendientes o en proceso de una persona (por su perfil de agenda). */
export async function myTaskLines(
  organizationId: string,
  professionalId: string
): Promise<{ lines: string[]; total: number }> {
  const db = getDb();
  const pro = await db
    .select({ userId: schema.agendaProfessional.userId })
    .from(schema.agendaProfessional)
    .where(scoped(schema.agendaProfessional.organizationId, organizationId, eq(schema.agendaProfessional.id, professionalId)))
    .limit(1)
    .then((r) => r[0] ?? null);
  if (!pro?.userId) return { lines: [], total: 0 };
  const t = schema.task;
  const cond = scoped(
    t.organizationId,
    organizationId,
    eq(t.assignedToUserId, pro.userId),
    inArray(t.status, ["pendiente", "en_proceso"])
  );
  const [rows, totals] = await Promise.all([
    db
      .select({ title: t.title, due: t.dueDate, priority: t.priority })
      .from(t)
      .where(cond)
      .orderBy(sql`${t.dueDate} asc nulls last`, desc(t.createdAt))
      .limit(STAFF_LIST_LIMIT),
    db.select({ n: count() }).from(t).where(cond),
  ]);
  const lines = rows.map((r) => {
    const due = r.due ? ` — vence ${r.due.toLocaleDateString("es-MX", { day: "numeric", month: "short" })}` : "";
    const urgent = r.priority === "urgente" || r.priority === "alta" ? " ❗" : "";
    return `${r.title}${due}${urgent}`;
  });
  return { lines, total: Number(totals[0]?.n ?? 0) };
}

/** Tickets abiertos o en proceso, los más urgentes primero. */
export async function openTicketLines(organizationId: string): Promise<{ lines: string[]; total: number }> {
  const t = schema.ticket;
  const cond = scoped(t.organizationId, organizationId, inArray(t.status, ["abierto", "en_proceso"]));
  const db = getDb();
  const [rows, totals] = await Promise.all([
    db
      .select({ number: t.number, title: t.title, priority: t.priority, status: t.status })
      .from(t)
      .where(cond)
      .orderBy(
        sql`case ${t.priority} when 'urgente' then 0 when 'alta' then 1 when 'media' then 2 else 3 end`,
        desc(t.createdAt)
      )
      .limit(STAFF_LIST_LIMIT),
    db.select({ n: count() }).from(t).where(cond),
  ]);
  const lines = rows.map((r) => `#${r.number} ${r.title} (${r.priority}${r.status === "en_proceso" ? ", en proceso" : ""})`);
  return { lines, total: Number(totals[0]?.n ?? 0) };
}

/** Cifras del «Resumen del día». */
export async function daySummary(organizationId: string): Promise<{
  date: string;
  citas: number;
  nuevos: number;
  sinResponder: number;
  pendientes: number;
}> {
  const [today, nuevos, sin, pend] = await Promise.all([
    bookingLinesForDay(organizationId, 0),
    newLeadLines(organizationId),
    unansweredLines(organizationId),
    pendingChargeLines(organizationId),
  ]);
  return {
    date: today.date,
    citas: today.lines.length,
    nuevos: nuevos.length,
    sinResponder: sin.total,
    pendientes: pend.total,
  };
}

/* ───────── Módulos internos: tareas del equipo, etiquetas, macros y contabilidad (de solo lectura) ─────────
 * Estos temas piden una página en el rol de quien pregunta (ver `StaffTopicDef.requires` y `staffTopicAllowed`):
 * el CÓDIGO decide, antes de llamar a cualquiera de estas funciones. Nada de esto llega jamás a un cliente. */

const money = (cents: number, currency: string | null) =>
  (cents / 100).toLocaleString("es-MX", { style: "currency", currency: currency || "MXN" });

/** Tareas pendientes o en proceso de TODO el equipo, con su responsable; `overdueOnly` = solo las que ya vencieron. */
export async function teamTaskLines(
  organizationId: string,
  opts: { overdueOnly: boolean }
): Promise<{ lines: string[]; total: number }> {
  const t = schema.task;
  const open = inArray(t.status, ["pendiente", "en_proceso"]);
  const cond = opts.overdueOnly
    ? scoped(t.organizationId, organizationId, open, sql`${t.dueDate} is not null`, lt(t.dueDate, new Date()))
    : scoped(t.organizationId, organizationId, open);
  const db = getDb();
  const [rows, totals] = await Promise.all([
    db
      .select({ title: t.title, due: t.dueDate, priority: t.priority, who: schema.user.name })
      .from(t)
      .leftJoin(schema.user, eq(schema.user.id, t.assignedToUserId))
      .where(cond)
      .orderBy(sql`${t.dueDate} asc nulls last`, desc(t.createdAt))
      .limit(STAFF_LIST_LIMIT),
    db.select({ n: count() }).from(t).where(cond),
  ]);
  const lines = rows.map((r) => {
    const due = r.due ? ` — vence ${r.due.toLocaleDateString("es-MX", { day: "numeric", month: "short" })}` : "";
    const urgent = r.priority === "urgente" || r.priority === "alta" ? " ❗" : "";
    return `${r.title} — ${r.who || "sin asignar"}${due}${urgent}`;
  });
  return { lines, total: Number(totals[0]?.n ?? 0) };
}

/** Cuántos tratos hay en cada etapa del pipeline, en el orden de las etapas. */
export async function stageCountLines(organizationId: string): Promise<{ lines: string[]; total: number }> {
  const db = getDb();
  const rows = await db
    .select({ name: schema.pipelineStage.name, n: count(schema.lead.id) })
    .from(schema.pipelineStage)
    .leftJoin(schema.lead, eq(schema.lead.stageId, schema.pipelineStage.id))
    .where(scoped(schema.pipelineStage.organizationId, organizationId))
    .groupBy(schema.pipelineStage.id, schema.pipelineStage.name, schema.pipelineStage.position)
    .orderBy(asc(schema.pipelineStage.position));
  const total = rows.reduce((s, r) => s + Number(r.n), 0);
  if (total === 0) return { lines: [], total: 0 };
  return { lines: rows.map((r) => `${r.name} — ${Number(r.n)}`), total };
}

/** Las etiquetas del negocio con cuántos contactos tiene cada una (las más usadas primero). */
export async function tagCountLines(organizationId: string): Promise<{ lines: string[]; total: number }> {
  const db = getDb();
  const rows = await db
    .select({ name: schema.tag.name, n: count(schema.contactTag.contactId) })
    .from(schema.tag)
    .leftJoin(schema.contactTag, eq(schema.contactTag.tagId, schema.tag.id))
    .where(scoped(schema.tag.organizationId, organizationId))
    .groupBy(schema.tag.id, schema.tag.name)
    .orderBy(desc(count(schema.contactTag.contactId)), asc(schema.tag.name))
    .limit(25);
  const lines = rows.map((r) => `${r.name} — ${Number(r.n)} ${Number(r.n) === 1 ? "contacto" : "contactos"}`);
  return { lines, total: rows.length };
}

/** Contactos con la etiqueta que se nombra en el mensaje (si no se reconoce ninguna, total 0 y sin nombre). */
export async function contactsWithTagLines(
  organizationId: string,
  text: string | null
): Promise<{ tag: string | null; lines: string[]; total: number }> {
  const db = getDb();
  const tags = await db
    .select({ id: schema.tag.id, name: schema.tag.name })
    .from(schema.tag)
    .where(scoped(schema.tag.organizationId, organizationId));
  const picked = pickTagFromText(
    tags.map((x) => x.name),
    text
  );
  const found = picked ? tags.find((x) => x.name === picked) : null;
  if (!found) return { tag: null, lines: [], total: 0 };
  const cond = and(eq(schema.contactTag.tagId, found.id), eq(schema.contact.organizationId, organizationId));
  const [rows, totals] = await Promise.all([
    db
      .select({ name: schema.contact.name })
      .from(schema.contactTag)
      .innerJoin(schema.contact, eq(schema.contact.id, schema.contactTag.contactId))
      .where(cond)
      .orderBy(asc(schema.contact.name))
      .limit(STAFF_LIST_LIMIT),
    db
      .select({ n: count() })
      .from(schema.contactTag)
      .innerJoin(schema.contact, eq(schema.contact.id, schema.contactTag.contactId))
      .where(cond),
  ]);
  return {
    tag: found.name,
    lines: rows.map((r) => r.name || "Sin nombre"),
    total: Number(totals[0]?.n ?? 0),
  };
}

/** Macros del negocio (solo se listan: aquí no se ejecuta ninguna). */
export async function macroLines(organizationId: string): Promise<{ lines: string[]; total: number }> {
  const rows = await getDb()
    .select({ name: schema.automationMacro.name, steps: schema.automationMacro.steps })
    .from(schema.automationMacro)
    .where(scoped(schema.automationMacro.organizationId, organizationId))
    .orderBy(asc(schema.automationMacro.position))
    .limit(30);
  const lines = rows.map((r) => {
    const n = Array.isArray(r.steps) ? r.steps.length : 0;
    return `${r.name} — ${n} ${n === 1 ? "paso" : "pasos"}`;
  });
  return { lines, total: rows.length };
}

/** Lo cobrado en el mes en curso (zona horaria del negocio): links de pago pagados + pagos manuales, por moneda. */
export async function collectedThisMonth(
  organizationId: string
): Promise<{ month: string; lines: string[]; total: number }> {
  const settings = await getSettings(organizationId);
  const today = partsInTz(new Date().toISOString(), settings.timezone).date;
  const start =
    zonedWallClockToUtc(`${today.slice(0, 7)}-01`, "00:00", settings.timezone) ??
    new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  const month = start.toLocaleDateString("es-MX", { month: "long", year: "numeric", timeZone: settings.timezone });
  const db = getDb();
  const l = schema.paymentLink;
  const m = schema.manualPayment;
  const [online, manual] = await Promise.all([
    db
      .select({ currency: l.currency, cents: sql<number>`coalesce(sum(${l.amountCents}), 0)`, n: count() })
      .from(l)
      .where(scoped(l.organizationId, organizationId, eq(l.status, "paid"), gte(l.paidAt, start)))
      .groupBy(l.currency),
    db
      .select({ currency: m.currency, cents: sql<number>`coalesce(sum(${m.amountCents}), 0)`, n: count() })
      .from(m)
      .where(scoped(m.organizationId, organizationId, gte(m.paidAt, start)))
      .groupBy(m.currency),
  ]);
  const byCurrency = new Map<string, { cents: number; online: number; manual: number }>();
  for (const r of online) {
    const e = byCurrency.get(r.currency) ?? { cents: 0, online: 0, manual: 0 };
    e.cents += Number(r.cents);
    e.online += Number(r.n);
    byCurrency.set(r.currency, e);
  }
  for (const r of manual) {
    const e = byCurrency.get(r.currency) ?? { cents: 0, online: 0, manual: 0 };
    e.cents += Number(r.cents);
    e.manual += Number(r.n);
    byCurrency.set(r.currency, e);
  }
  const lines = [...byCurrency.entries()].map(
    ([currency, e]) => `${money(e.cents, currency)} — ${e.online} en línea, ${e.manual} manuales`
  );
  const total = [...byCurrency.values()].reduce((a, e) => a + e.online + e.manual, 0);
  return { month, lines, total };
}

/** Recibos y facturas (no cotizaciones), los más recientes primero; `onlyPending` = los que siguen sin pagarse. */
export async function invoiceLines(
  organizationId: string,
  opts: { onlyPending: boolean }
): Promise<{ lines: string[]; total: number }> {
  const i = schema.invoice;
  const kinds = inArray(i.docType, ["recibo", "factura"]);
  const cond = opts.onlyPending
    ? scoped(i.organizationId, organizationId, kinds, eq(i.status, "pendiente"))
    : scoped(i.organizationId, organizationId, kinds);
  const db = getDb();
  const [rows, totals] = await Promise.all([
    db
      .select({ number: i.number, client: i.clientName, cents: i.totalCents, currency: i.currency, status: i.status })
      .from(i)
      .where(cond)
      .orderBy(desc(i.issueDate))
      .limit(STAFF_LIST_LIMIT),
    db.select({ n: count() }).from(i).where(cond),
  ]);
  const lines = rows.map((r) => `${r.number} — ${r.client} — ${money(r.cents, r.currency)} (${r.status})`);
  return { lines, total: Number(totals[0]?.n ?? 0) };
}
