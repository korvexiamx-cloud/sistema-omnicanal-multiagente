import { and, asc, count, desc, eq, gte, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { CHANNEL_LABEL } from "@/lib/channels";
import { addDaysISO, dayIsoInTz, zonedWallClockToUtc } from "@/lib/time/slots";
import { getSettings } from "@/server/agenda/settings";
import { getReportMetrics } from "@/server/reports/metrics";

/**
 * Reportes de datos (citas, ventas y cobros, conversaciones, clientes y embudo).
 * Cada uno devuelve la MISMA estructura — se ve en pantalla y se exporta a PDF
 * sin recalcular. Las conversaciones y citas del Laboratorio (`is_test`) nunca
 * entran.
 */

const REPORT_TYPES = ["citas", "ventas", "conversaciones", "embudo"] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

const REPORT_TITLE: Record<ReportType, string> = {
  citas: "Reporte de citas",
  ventas: "Reporte de ventas y cobros",
  conversaciones: "Reporte de conversaciones y atención",
  embudo: "Reporte de clientes y embudo",
};

type ReportSection = {
  heading: string;
  headers: string[];
  rows: string[][];
  weights?: number[];
  align?: ("left" | "right")[];
  note?: string;
};

export type DataReport = {
  type: ReportType;
  title: string;
  /** "1 al 31 de octubre de 2026" */
  subtitle: string;
  from: string;
  to: string;
  summary: { label: string; value: string }[];
  sections: ReportSection[];
};

type ReportFilters = { professionalId?: string; status?: string };

const MAX_DETAIL_ROWS = 400;

const num = (n: number) => n.toLocaleString("es-MX");
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");
const money = (cents: number, currency: string) =>
  `${(cents / 100).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;

export function isReportType(v: string | null | undefined): v is ReportType {
  return (REPORT_TYPES as readonly string[]).includes(v ?? "");
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Rango en días de pared del negocio → instantes UTC [since, until). Máximo 366 días. */
export function resolveRange(from: string, to: string, tz: string): { since: Date; until: Date; from: string; to: string } | null {
  if (!DAY_RE.test(from) || !DAY_RE.test(to) || from > to) return null;
  const since = zonedWallClockToUtc(from, "00:00", tz);
  const until = zonedWallClockToUtc(addDaysISO(to, 1), "00:00", tz);
  if (!since || !until) return null;
  if (until.getTime() - since.getTime() > 366 * 86_400_000) return null;
  return { since, until, from, to };
}

function rangeLabel(from: string, to: string, tz: string): string {
  const f = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  void tz;
  return from === to ? f(from) : `${f(from)} al ${f(to)}`;
}

function fmtDateTime(d: Date, tz: string): string {
  return d.toLocaleString("es-MX", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz });
}

function fmtDay(d: Date, tz: string): string {
  return d.toLocaleDateString("es-MX", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: tz });
}

const BOOKING_STATUSES = ["agendada", "realizada", "no_show", "cancelada"] as const;
const BOOKING_STATUS: Record<string, string> = {
  agendada: "Agendada",
  realizada: "Realizada",
  no_show: "No asistió",
  cancelada: "Cancelada",
};

export async function buildDataReport(
  organizationId: string,
  type: ReportType,
  from: string,
  to: string,
  filters: ReportFilters = {}
): Promise<DataReport | null> {
  const settings = await getSettings(organizationId);
  const tz = settings.timezone;
  const range = resolveRange(from, to, tz);
  if (!range) return null;
  const base = { type, title: REPORT_TITLE[type], subtitle: rangeLabel(from, to, tz), from, to };

  switch (type) {
    case "citas":
      return { ...base, ...(await citas(organizationId, range, tz, filters)) };
    case "ventas":
      return { ...base, ...(await ventas(organizationId, range, tz)) };
    case "conversaciones":
      return { ...base, ...(await conversaciones(organizationId, range)) };
    case "embudo":
      return { ...base, ...(await embudo(organizationId, range, tz)) };
  }
}

type Range = { since: Date; until: Date };
type Body = Pick<DataReport, "summary" | "sections">;

/* ----------------------------------- Citas ----------------------------------- */

async function citas(orgId: string, range: Range, tz: string, filters: ReportFilters): Promise<Body> {
  const db = getDb();
  const rows = await db
    .select({
      id: schema.booking.id,
      scheduledAt: schema.booking.scheduledAt,
      status: schema.booking.status,
      serviceName: schema.booking.serviceName,
      contactName: schema.contact.name,
      proId: schema.booking.professionalId,
      proName: schema.agendaProfessional.name,
      locId: schema.booking.locationId,
      locName: schema.agendaLocation.name,
    })
    .from(schema.booking)
    .leftJoin(schema.contact, eq(schema.contact.id, schema.booking.contactId))
    .leftJoin(schema.agendaProfessional, eq(schema.agendaProfessional.id, schema.booking.professionalId))
    .leftJoin(schema.agendaLocation, eq(schema.agendaLocation.id, schema.booking.locationId))
    .where(
      scoped(
        schema.booking.organizationId,
        orgId,
        eq(schema.booking.kind, "session"),
        eq(schema.booking.isTest, false),
        gte(schema.booking.scheduledAt, range.since),
        lt(schema.booking.scheduledAt, range.until),
        filters.professionalId ? eq(schema.booking.professionalId, filters.professionalId) : undefined,
        filters.status && (BOOKING_STATUSES as readonly string[]).includes(filters.status)
          ? eq(schema.booking.status, filters.status as (typeof BOOKING_STATUSES)[number])
          : undefined
      )
    )
    .orderBy(asc(schema.booking.scheduledAt));

  const by = (s: string) => rows.filter((r) => r.status === s).length;
  const total = rows.length;
  const done = by("realizada");
  const summary = [
    { label: "Total de citas", value: num(total) },
    { label: "Realizadas", value: num(done) },
    { label: "No asistió", value: num(by("no_show")) },
    { label: "Canceladas", value: num(by("cancelada")) },
  ];

  const statusRows = Object.entries(BOOKING_STATUS).map(([k, label]) => [label, num(by(k)), pct(by(k), total)]);

  const perPro = new Map<string, { name: string; total: number; done: number }>();
  for (const r of rows) {
    // Las reservas de un lugar (salón, sala…) se cuentan por el lugar.
    const key = r.proId ?? (r.locId ? `loc:${r.locId}` : "");
    const e = perPro.get(key) ?? { name: r.proName ?? r.locName ?? "Sin asignar", total: 0, done: 0 };
    e.total += 1;
    if (r.status === "realizada") e.done += 1;
    perPro.set(key, e);
  }
  const proRows = [...perPro.values()].sort((a, b) => b.total - a.total).map((e) => [e.name, num(e.total), num(e.done), pct(e.done, e.total)]);

  const perService = new Map<string, number>();
  for (const r of rows) perService.set(r.serviceName ?? "Sin servicio", (perService.get(r.serviceName ?? "Sin servicio") ?? 0) + 1);
  const serviceRows = [...perService.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => [name, num(n)]);

  const detail = rows.slice(0, MAX_DETAIL_ROWS).map((r) => [
    fmtDateTime(r.scheduledAt, tz),
    r.contactName ?? "—",
    r.serviceName ?? "—",
    r.proName ?? r.locName ?? "—",
    BOOKING_STATUS[r.status] ?? r.status,
  ]);

  return {
    summary,
    sections: [
      { heading: "Por estado", headers: ["Estado", "Citas", "%"], rows: statusRows, weights: [3, 1, 1], align: ["left", "right", "right"] },
      { heading: "Por persona o lugar", headers: ["Persona o lugar", "Citas", "Realizadas", "% realizadas"], rows: proRows, weights: [3, 1, 1, 1], align: ["left", "right", "right", "right"] },
      { heading: "Por servicio", headers: ["Servicio", "Citas"], rows: serviceRows, weights: [4, 1], align: ["left", "right"] },
      {
        heading: "Detalle",
        headers: ["Fecha y hora", "Contacto", "Servicio", "Con / lugar", "Estado"],
        rows: detail,
        weights: [2.2, 2.4, 2.4, 2, 1.4],
        note: total > MAX_DETAIL_ROWS ? `Se muestran las primeras ${MAX_DETAIL_ROWS} de ${num(total)} citas. Acota el periodo para verlas todas.` : undefined,
      },
    ],
  };
}

/* ------------------------------- Ventas y cobros ------------------------------ */

async function ventas(orgId: string, range: Range, tz: string): Promise<Body> {
  const db = getDb();
  const docs = await db
    .select()
    .from(schema.invoice)
    .where(scoped(schema.invoice.organizationId, orgId, gte(schema.invoice.issueDate, range.since), lt(schema.invoice.issueDate, range.until)))
    .orderBy(asc(schema.invoice.issueDate));
  // Las cotizaciones no son venta: solo recibos y facturas.
  const sales = docs.filter((d) => d.docType !== "cotizacion" && d.status !== "cancelada");

  const allLinks = await db
    .select({ amountCents: schema.paymentLink.amountCents, currency: schema.paymentLink.currency, paidAt: schema.paymentLink.paidAt, linkId: schema.paymentLink.stripePaymentLinkId })
    .from(schema.paymentLink)
    .where(
      scoped(
        schema.paymentLink.organizationId,
        orgId,
        eq(schema.paymentLink.status, "paid"),
        gte(schema.paymentLink.paidAt, range.since),
        lt(schema.paymentLink.paidAt, range.until)
      )
    );

  // Con «recibo automático» el pago en línea ya está en los documentos (la nota lleva el id del link): no se suma dos veces.
  const links = allLinks.filter((l) => !sales.some((d) => d.notes?.includes(l.linkId)));

  const currencies = new Set<string>([...sales.map((s) => s.currency), ...links.map((l) => l.currency)]);
  if (currencies.size === 0) currencies.add("MXN");

  const sumBy = (rows: { currency: string; totalCents: number }[], cur: string) =>
    rows.filter((r) => r.currency === cur).reduce((a, r) => a + r.totalCents, 0);
  const paidDocs = sales.filter((s) => s.status === "pagada");
  const pendingDocs = sales.filter((s) => s.status === "pendiente");
  const linkTotal = (cur: string) => links.filter((l) => l.currency === cur).reduce((a, l) => a + l.amountCents, 0);

  const summary: { label: string; value: string }[] = [];
  for (const cur of currencies) {
    const suffix = currencies.size > 1 ? ` (${cur})` : "";
    summary.push({ label: `Facturado${suffix}`, value: money(sumBy(sales, cur), cur) });
    summary.push({ label: `Cobrado${suffix}`, value: money(sumBy(paidDocs, cur) + linkTotal(cur), cur) });
    summary.push({ label: `Por cobrar${suffix}`, value: money(sumBy(pendingDocs, cur), cur) });
  }
  summary.push({ label: "Documentos", value: num(sales.length) });

  const perMethod = new Map<string, { n: number; cents: Map<string, number> }>();
  for (const d of paidDocs) {
    const key = d.paymentMethod.trim() || "Sin especificar";
    const e = perMethod.get(key) ?? { n: 0, cents: new Map() };
    e.n += 1;
    e.cents.set(d.currency, (e.cents.get(d.currency) ?? 0) + d.totalCents);
    perMethod.set(key, e);
  }
  if (links.length > 0) {
    const e = perMethod.get("Pago en línea") ?? { n: 0, cents: new Map() };
    for (const l of links) {
      e.n += 1;
      e.cents.set(l.currency, (e.cents.get(l.currency) ?? 0) + l.amountCents);
    }
    perMethod.set("Pago en línea", e);
  }
  const methodRows = [...perMethod.entries()].map(([m, e]) => [
    m,
    num(e.n),
    [...e.cents.entries()].map(([cur, c]) => money(c, cur)).join(" · "),
  ]);

  const TYPE_LABEL: Record<string, string> = { recibo: "Recibo", factura: "Factura", cotizacion: "Cotización" };
  const STATUS_LABEL: Record<string, string> = { pendiente: "Pendiente", pagada: "Pagada", cancelada: "Cancelada" };
  const detail = sales.slice(0, MAX_DETAIL_ROWS).map((d) => [
    d.number,
    fmtDay(d.issueDate, tz),
    d.clientName,
    TYPE_LABEL[d.docType] ?? d.docType,
    STATUS_LABEL[d.status] ?? d.status,
    money(d.totalCents, d.currency),
  ]);

  return {
    summary,
    sections: [
      { heading: "Cobros por forma de pago", headers: ["Forma de pago", "Documentos", "Monto"], rows: methodRows, weights: [3, 1, 2.5], align: ["left", "right", "right"] },
      {
        heading: "Recibos y facturas emitidos",
        headers: ["Folio", "Fecha", "Cliente", "Tipo", "Estado", "Total"],
        rows: detail,
        weights: [1.5, 1.3, 3, 1.2, 1.3, 2],
        align: ["left", "left", "left", "left", "left", "right"],
        note: sales.length > MAX_DETAIL_ROWS ? `Se muestran los primeros ${MAX_DETAIL_ROWS} de ${num(sales.length)} documentos.` : "Las cotizaciones y los documentos cancelados no cuentan como venta.",
      },
    ],
  };
}

/* -------------------------- Conversaciones y atención ------------------------- */

async function conversaciones(orgId: string, range: Range): Promise<Body> {
  const db = getDb();
  const inRange = and(gte(schema.message.createdAt, range.since), lt(schema.message.createdAt, range.until));
  const real = eq(schema.conversation.isTest, false);

  const [byChannelDir, byOrigin, byPerson, active] = await Promise.all([
    db
      .select({ channel: schema.conversation.channel, direction: schema.message.direction, n: count() })
      .from(schema.message)
      .innerJoin(schema.conversation, eq(schema.conversation.id, schema.message.conversationId))
      .where(scoped(schema.message.organizationId, orgId, real, inRange))
      .groupBy(schema.conversation.channel, schema.message.direction),
    db
      .select({ origin: schema.message.origin, n: count() })
      .from(schema.message)
      .innerJoin(schema.conversation, eq(schema.conversation.id, schema.message.conversationId))
      .where(scoped(schema.message.organizationId, orgId, real, eq(schema.message.direction, "out"), inRange))
      .groupBy(schema.message.origin),
    db
      .select({ name: schema.user.name, n: count() })
      .from(schema.message)
      .innerJoin(schema.conversation, eq(schema.conversation.id, schema.message.conversationId))
      .innerJoin(schema.user, eq(schema.user.id, schema.message.sentByUserId))
      .where(scoped(schema.message.organizationId, orgId, real, eq(schema.message.direction, "out"), inRange))
      .groupBy(schema.user.name)
      .orderBy(desc(count())),
    db
      .select({ n: sql<number>`count(distinct ${schema.message.conversationId})::int` })
      .from(schema.message)
      .innerJoin(schema.conversation, eq(schema.conversation.id, schema.message.conversationId))
      .where(scoped(schema.message.organizationId, orgId, real, inRange)),
  ]);

  const inbound = byChannelDir.filter((r) => r.direction === "in").reduce((a, r) => a + r.n, 0);
  const outbound = byChannelDir.filter((r) => r.direction === "out").reduce((a, r) => a + r.n, 0);
  const ai = byOrigin.find((o) => o.origin === "ai")?.n ?? 0;

  const channels = [...new Set(byChannelDir.map((r) => r.channel))];
  const channelRows = channels.map((ch) => {
    const i = byChannelDir.find((r) => r.channel === ch && r.direction === "in")?.n ?? 0;
    const o = byChannelDir.find((r) => r.channel === ch && r.direction === "out")?.n ?? 0;
    return [CHANNEL_LABEL[ch] ?? ch, num(i), num(o), num(i + o)];
  });

  const ORIGIN: Record<string, string> = { ai: "Agente de IA", operator: "Persona desde el CRM", manual: "Desde el teléfono", template: "Plantillas" };
  const originRows = byOrigin.map((o) => [ORIGIN[o.origin] ?? o.origin, num(o.n), pct(o.n, outbound)]);
  const personRows = byPerson.map((p) => [p.name, num(p.n)]);

  return {
    summary: [
      { label: "Conversaciones con actividad", value: num(active[0]?.n ?? 0) },
      { label: "Mensajes recibidos", value: num(inbound) },
      { label: "Mensajes enviados", value: num(outbound) },
      { label: "Respondidos por la IA", value: pct(ai, outbound) },
    ],
    sections: [
      { heading: "Mensajes por canal", headers: ["Canal", "Recibidos", "Enviados", "Total"], rows: channelRows, weights: [3, 1, 1, 1], align: ["left", "right", "right", "right"] },
      { heading: "Quién responde", headers: ["Origen del mensaje enviado", "Mensajes", "%"], rows: originRows, weights: [3, 1, 1], align: ["left", "right", "right"] },
      { heading: "Mensajes enviados por persona", headers: ["Persona", "Mensajes"], rows: personRows, weights: [4, 1], align: ["left", "right"], note: "Solo cuenta lo que una persona escribió desde el CRM." },
    ],
  };
}

/* ------------------------------ Clientes y embudo ----------------------------- */

async function embudo(orgId: string, range: Range, tz: string): Promise<Body> {
  const db = getDb();
  const metrics = await getReportMetrics(orgId, range);
  const newContacts = await db
    .select({ id: schema.contact.id, name: schema.contact.name, channel: schema.contact.channel, createdAt: schema.contact.createdAt })
    .from(schema.contact)
    .where(scoped(schema.contact.organizationId, orgId, gte(schema.contact.createdAt, range.since), lt(schema.contact.createdAt, range.until)))
    .orderBy(asc(schema.contact.createdAt));

  const cur = metrics.totals.currency ?? "MXN";
  const rate = metrics.totals.conversionRate;
  const summary = [
    { label: "Contactos nuevos", value: num(newContacts.length) },
    { label: "Tratos ganados", value: num(metrics.totals.won) },
    { label: "Tratos perdidos", value: num(metrics.totals.lost) },
    { label: "Conversión", value: rate === null ? "—" : `${Math.round(rate * 100)}%` },
    { label: "Ventas ganadas", value: money(metrics.totals.revenueCents, cur) },
  ];

  const KIND: Record<string, string> = { open: "En proceso", won: "Ganado", lost: "Perdido" };
  const funnelRows = metrics.funnel.map((f) => [f.name, KIND[f.kind] ?? f.kind, num(f.count)]);
  const channelRows = metrics.byChannel.map((c) => [CHANNEL_LABEL[c.channel] ?? c.channel, num(c.created), num(c.won), num(c.lost), money(c.revenueCents, c.currency ?? cur)]);

  const perChannel = new Map<string, number>();
  for (const c of newContacts) perChannel.set(c.channel, (perChannel.get(c.channel) ?? 0) + 1);
  const originRows = [...perChannel.entries()].sort((a, b) => b[1] - a[1]).map(([ch, n]) => [CHANNEL_LABEL[ch as keyof typeof CHANNEL_LABEL] ?? ch, num(n)]);

  const detail = newContacts.slice(0, MAX_DETAIL_ROWS).map((c) => [fmtDay(c.createdAt, tz), c.name, CHANNEL_LABEL[c.channel] ?? c.channel]);

  return {
    summary,
    sections: [
      { heading: "Contactos nuevos por canal", headers: ["Canal", "Contactos"], rows: originRows, weights: [4, 1], align: ["left", "right"] },
      { heading: "Embudo hoy (por etapa)", headers: ["Etapa", "Tipo", "Tratos"], rows: funnelRows, weights: [3, 2, 1], align: ["left", "left", "right"], note: "Cómo está el embudo al día de hoy; no depende del periodo." },
      { heading: "Resultados por canal en el periodo", headers: ["Canal", "Nuevos", "Ganados", "Perdidos", "Ventas"], rows: channelRows, weights: [2.5, 1, 1, 1, 2.5], align: ["left", "right", "right", "right", "right"] },
      {
        heading: "Contactos nuevos",
        headers: ["Fecha", "Nombre", "Canal"],
        rows: detail,
        weights: [1.5, 4, 2],
        note: newContacts.length > MAX_DETAIL_ROWS ? `Se muestran los primeros ${MAX_DETAIL_ROWS} de ${num(newContacts.length)} contactos.` : undefined,
      },
    ],
  };
}

/** Hoy y hace N días como YYYY-MM-DD en la zona del negocio (para los atajos de la pantalla). */
export function todayInOrgTz(tz: string): string {
  return dayIsoInTz(new Date(), tz);
}
