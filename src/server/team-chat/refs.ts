import { and, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  CHAT_MAX_REFS,
  CHAT_REF_LABEL,
  CHAT_REF_PAGE,
  CHAT_REF_TYPES,
  type ChatRef,
  type ChatRefCard,
  type ChatRefType,
} from "@/lib/team-chat";
import type { Access } from "@/lib/permissions";
import { mapsLinkFor } from "@/lib/location-share";

/**
 * Referencias a objetos del CRM dentro de un mensaje del chat de equipo:
 * Tarea, Ticket, Factura, Recibo, Producto (del Catálogo) y Ubicación (ficha de un lugar). Lo que se muestra se resuelve por QUIEN
 * mira: si su rol no ve esa sección, la tarjeta no revela el contenido (solo
 * el tipo). Adjuntar exige poder ver la sección.
 */

const money = (cents: number, currency: string) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency }).format(cents / 100);

const canSee = (access: Access, type: ChatRefType) => access.pages.has(CHAT_REF_PAGE[type] as never);

type RefCandidate = { id: string; title: string; subtitle: string | null; status: string | null };

/** Búsqueda para el selector (comando «/» o botón): solo de lo que el rol puede ver. */
export async function searchRefs(
  organizationId: string,
  access: Access,
  type: ChatRefType,
  q: string
): Promise<RefCandidate[]> {
  if (!canSee(access, type)) return [];
  const db = getDb();
  const term = q.trim();
  if (type === "task") {
    const rows = await db
      .select({ id: schema.task.id, title: schema.task.title, status: schema.task.status, contact: schema.contact.name })
      .from(schema.task)
      .leftJoin(schema.contact, eq(schema.contact.id, schema.task.contactId))
      .where(scoped(schema.task.organizationId, organizationId, term ? ilike(schema.task.title, `%${term}%`) : undefined))
      .orderBy(desc(schema.task.createdAt))
      .limit(15);
    return rows.map((r) => ({ id: r.id, title: r.title, subtitle: r.contact, status: r.status }));
  }
  if (type === "ticket") {
    const num = /^#?\d+$/.test(term) ? Number(term.replace("#", "")) : null;
    const rows = await db
      .select({ id: schema.ticket.id, number: schema.ticket.number, title: schema.ticket.title, status: schema.ticket.status })
      .from(schema.ticket)
      .where(
        scoped(
          schema.ticket.organizationId,
          organizationId,
          term ? or(ilike(schema.ticket.title, `%${term}%`), num !== null ? eq(schema.ticket.number, num) : undefined) : undefined
        )
      )
      .orderBy(desc(schema.ticket.createdAt))
      .limit(15);
    return rows.map((r) => ({ id: r.id, title: `#${r.number} ${r.title}`, subtitle: null, status: r.status }));
  }
  if (type === "product") {
    const rows = await db
      .select({
        id: schema.catalogItem.id,
        name: schema.catalogItem.name,
        priceCents: schema.catalogItem.priceCents,
        currency: schema.catalogItem.currency,
        available: schema.catalogItem.available,
      })
      .from(schema.catalogItem)
      .where(scoped(schema.catalogItem.organizationId, organizationId, term ? ilike(schema.catalogItem.name, `%${term}%`) : undefined))
      .orderBy(schema.catalogItem.name)
      .limit(15);
    return rows.map((r) => ({
      id: r.id,
      title: r.name,
      subtitle: r.priceCents != null ? money(r.priceCents, r.currency || "MXN") : null,
      status: r.available ? null : "no disponible",
    }));
  }
  if (type === "location") {
    const rows = await db
      .select({ id: schema.agendaLocation.id, name: schema.agendaLocation.name, address: schema.agendaLocation.address })
      .from(schema.agendaLocation)
      .where(scoped(schema.agendaLocation.organizationId, organizationId, term ? ilike(schema.agendaLocation.name, `%${term}%`) : undefined))
      .orderBy(schema.agendaLocation.name)
      .limit(15);
    return rows.map((r) => ({ id: r.id, title: r.name, subtitle: r.address, status: null }));
  }
  const rows = await db
    .select({
      id: schema.invoice.id,
      number: schema.invoice.number,
      clientName: schema.invoice.clientName,
      totalCents: schema.invoice.totalCents,
      currency: schema.invoice.currency,
      status: schema.invoice.status,
    })
    .from(schema.invoice)
    .where(
      scoped(
        schema.invoice.organizationId,
        organizationId,
        eq(schema.invoice.docType, type === "invoice" ? "factura" : "recibo"),
        term ? or(ilike(schema.invoice.clientName, `%${term}%`), ilike(schema.invoice.number, `%${term}%`)) : undefined
      )
    )
    .orderBy(desc(schema.invoice.createdAt))
    .limit(15);
  return rows.map((r) => ({
    id: r.id,
    title: `${r.number} · ${r.clientName}`,
    subtitle: money(r.totalCents, r.currency),
    status: r.status,
  }));
}

/** Normaliza lo que manda el cliente: tipos válidos, sin repetidos, tope. */
export function cleanRefs(raw: unknown): ChatRef[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ChatRef[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const { type, id } = r as { type?: unknown; id?: unknown };
    if (typeof id !== "string" || !id || !CHAT_REF_TYPES.includes(type as ChatRefType)) continue;
    const key = `${type}:${id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ type: type as ChatRefType, id });
    if (out.length >= CHAT_MAX_REFS) break;
  }
  return out;
}

/** Cada referencia debe existir en ESTE negocio y el que escribe debe poder verla. Devuelve las que no. */
export async function invalidRefs(organizationId: string, access: Access, refs: ChatRef[]): Promise<ChatRef[]> {
  const bad: ChatRef[] = [];
  const found = await loadRefObjects(organizationId, refs);
  for (const r of refs) {
    if (!canSee(access, r.type) || !found.has(`${r.type}:${r.id}`)) bad.push(r);
  }
  return bad;
}

type Loaded = Omit<ChatRefCard, "restricted" | "missing" | "type" | "id">;

async function loadRefObjects(organizationId: string, refs: ChatRef[]): Promise<Map<string, Loaded>> {
  const db = getDb();
  const out = new Map<string, Loaded>();
  const ids = (t: ChatRefType) => refs.filter((r) => r.type === t).map((r) => r.id);
  if (ids("task").length) {
    const rows = await db
      .select({ id: schema.task.id, title: schema.task.title, status: schema.task.status, contact: schema.contact.name })
      .from(schema.task)
      .leftJoin(schema.contact, eq(schema.contact.id, schema.task.contactId))
      .where(and(eq(schema.task.organizationId, organizationId), inArray(schema.task.id, ids("task"))));
    for (const r of rows) out.set(`task:${r.id}`, { title: r.title, subtitle: r.contact, status: r.status, href: "/comercial/tareas" });
  }
  if (ids("ticket").length) {
    const rows = await db
      .select({ id: schema.ticket.id, number: schema.ticket.number, title: schema.ticket.title, status: schema.ticket.status })
      .from(schema.ticket)
      .where(and(eq(schema.ticket.organizationId, organizationId), inArray(schema.ticket.id, ids("ticket"))));
    for (const r of rows) out.set(`ticket:${r.id}`, { title: `#${r.number} ${r.title}`, subtitle: null, status: r.status, href: `/comercial/tickets?ticket=${r.id}` });
  }
  if (ids("product").length) {
    const rows = await db
      .select({
        id: schema.catalogItem.id,
        name: schema.catalogItem.name,
        priceCents: schema.catalogItem.priceCents,
        currency: schema.catalogItem.currency,
        available: schema.catalogItem.available,
        imageMime: schema.catalogItem.imageMime,
        description: schema.catalogItem.description,
      })
      .from(schema.catalogItem)
      .where(and(eq(schema.catalogItem.organizationId, organizationId), inArray(schema.catalogItem.id, ids("product"))));
    for (const r of rows) {
      const price = r.priceCents != null ? money(r.priceCents, r.currency || "MXN") : null;
      out.set(`product:${r.id}`, {
        title: r.name,
        subtitle: [price, r.description?.slice(0, 80)].filter(Boolean).join(" · ") || null,
        status: r.available ? null : "no disponible",
        href: "/negocio/catalogo",
        imageUrl: r.imageMime ? `/api/catalog/${r.id}/image` : null,
      });
    }
  }
  if (ids("location").length) {
    const rows = await db
      .select({
        id: schema.agendaLocation.id,
        name: schema.agendaLocation.name,
        address: schema.agendaLocation.address,
        googleMapsUrl: schema.agendaLocation.googleMapsUrl,
        appleMapsUrl: schema.agendaLocation.appleMapsUrl,
      })
      .from(schema.agendaLocation)
      .where(and(eq(schema.agendaLocation.organizationId, organizationId), inArray(schema.agendaLocation.id, ids("location"))));
    for (const r of rows) {
      out.set(`location:${r.id}`, { title: r.name, subtitle: r.address, status: null, href: mapsLinkFor(r), external: true });
    }
  }
  const docIds = [...ids("invoice"), ...ids("receipt")];
  if (docIds.length) {
    const rows = await db
      .select({
        id: schema.invoice.id,
        docType: schema.invoice.docType,
        number: schema.invoice.number,
        clientName: schema.invoice.clientName,
        totalCents: schema.invoice.totalCents,
        currency: schema.invoice.currency,
        status: schema.invoice.status,
      })
      .from(schema.invoice)
      .where(and(eq(schema.invoice.organizationId, organizationId), inArray(schema.invoice.id, docIds)));
    for (const r of rows) {
      const type: ChatRefType = r.docType === "recibo" ? "receipt" : "invoice";
      out.set(`${type}:${r.id}`, {
        title: `${r.number} · ${r.clientName}`,
        subtitle: money(r.totalCents, r.currency),
        status: r.status,
        href: "/contabilidad/recibos",
      });
    }
  }
  return out;
}

/** Tarjetas para mostrar: las que el rol no puede ver quedan «restringidas»; las borradas, «missing». */
export async function resolveCards(organizationId: string, access: Access, refs: ChatRef[]): Promise<ChatRefCard[]> {
  if (refs.length === 0) return [];
  const found = await loadRefObjects(organizationId, refs);
  return refs.map((r): ChatRefCard => {
    if (!canSee(access, r.type)) {
      return { type: r.type, id: r.id, title: `${CHAT_REF_LABEL[r.type]} (sin acceso)`, subtitle: null, status: null, href: null, restricted: true };
    }
    const hit = found.get(`${r.type}:${r.id}`);
    if (!hit) return { type: r.type, id: r.id, title: `${CHAT_REF_LABEL[r.type]} (ya no existe)`, subtitle: null, status: null, href: null, missing: true };
    return { type: r.type, id: r.id, ...hit };
  });
}
