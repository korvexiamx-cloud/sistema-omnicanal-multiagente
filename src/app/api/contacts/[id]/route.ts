import { eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth, withCapability, withManager } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { normalizeMx } from "@/lib/meta/client";
import {
  getContactById,
  getContactStage,
  serializeContact,
} from "@/server/contacts";
import { upsertFicha } from "@/server/bot/ficha";
import { pagosEnabled } from "@/server/payments/flag";
import { logAudit } from "@/server/audit/log";
import { deactivatePendingLinks } from "@/server/payments/links";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export const GET = withAuth(async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const contact = await getContactById(session.organizationId, id);
  if (!contact) return apiError(404, "not_found", "Contacto no encontrado");
  const stageRow = await getContactStage(session.organizationId, id);
  return Response.json({
    contact: serializeContact(contact),
    stage: stageRow
      ? {
          id: stageRow.stage.id,
          name: stageRow.stage.name,
          position: stageRow.stage.position,
          kind: stageRow.stage.kind,
        }
      : null,
    lead: stageRow ? { id: stageRow.lead.id, priority: stageRow.lead.priority ?? null, priorityManual: stageRow.lead.priorityManual } : null,
  });
});

const patchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  notes: z.string().max(4000).nullable().optional(),
  /**
   * Teléfono capturado a mano (Instagram/Messenger/Telegram no lo entregan).
   * Solo el atributo `phone`: la identidad del contacto (`wa_identity`) no se
   * toca, así que no parte ni fusiona contactos. null/"" lo borra.
   */
  phone: z.string().trim().max(30).nullable().optional(),
  archived: z.boolean().optional(),
  /**
   * Parche de la ficha: solo las claves que cambian. `null` borra una clave.
   * No es un reemplazo — el agente sigue escribiendo mientras el dueño
   * corrige, y mandar la ficha entera haría que el último en guardar le
   * borrara lo recién descubierto al otro.
   */
  ficha: z.record(z.unknown()).optional(),
});

export const PATCH = withCapability("contacts_edit", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  // La ficha va por su propia puerta —la MISMA que usa el cerebro externo en
  // `PUT /api/bot/ficha`— para heredar el merge y las cotas. Escribirla aquí
  // con un `set` plano sería un segundo camino con otras reglas.
  if (body.data.ficha !== undefined) {
    const res = await upsertFicha({
      organizationId: session.organizationId,
      contactId: id,
      ficha: body.data.ficha,
    });
    if (!res) return apiError(404, "not_found", "Contacto no encontrado");
  }

  const set: Record<string, unknown> = { updatedAt: new Date() };
  if (body.data.name !== undefined) {
    set.name = body.data.name;
    // Lo escribio una persona: a partir de aqui WhatsApp ya no lo pisa (#51).
    set.nameSource = "manual";
  }
  if (body.data.notes !== undefined) set.notes = body.data.notes;
  if (body.data.phone !== undefined) {
    const digits = (body.data.phone ?? "").replace(/\D/g, "");
    if (digits && (digits.length < 8 || digits.length > 15)) {
      return apiError(422, "invalid_phone", "Teléfono inválido: usa de 8 a 15 dígitos, con lada");
    }
    // 10 dígitos = número mexicano sin lada de país.
    set.phone = digits ? (digits.length === 10 ? `52${digits}` : normalizeMx(digits)) : null;
  }
  if (body.data.archived !== undefined) {
    set.archivedAt = body.data.archived ? new Date() : null;
  }

  const db = getDb();
  const updated = await db
    .update(schema.contact)
    .set(set)
    .where(
      scoped(
        schema.contact.organizationId,
        session.organizationId,
        eq(schema.contact.id, id)
      )
    )
    .returning();
  if (!updated[0]) return apiError(404, "not_found", "Contacto no encontrado");
  return Response.json({ contact: serializeContact(updated[0]) });
});

/**
 * Borra el contacto y TODO lo suyo (conversaciones, mensajes, lead y su
 * historial) por cascada — no se puede deshacer. Para ocultarlo sin perder
 * nada está "archivar".
 */
export const DELETE = withManager(async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const db = getDb();
  const before = await getContactById(session.organizationId, id);
  // Los cobros pendientes se desactivan en Stripe ANTES de que la cascada
  // borre sus filas: si no, el link seguiría cobrando sin que el CRM se entere.
  if (pagosEnabled()) {
    await deactivatePendingLinks(session.organizationId, { contactId: id });
  }
  const deleted = await db
    .delete(schema.contact)
    .where(
      scoped(
        schema.contact.organizationId,
        session.organizationId,
        eq(schema.contact.id, id)
      )
    )
    .returning({ id: schema.contact.id });
  if (!deleted[0]) return apiError(404, "not_found", "Contacto no encontrado");
  await logAudit({
    organizationId: session.organizationId,
    actor: { userId: session.userId },
    action: "contact.deleted",
    entityType: "contact",
    entityId: id,
    metadata: { name: before?.name ?? null, phone: before?.phone ?? null },
  });
  return Response.json({ deleted: true });
});
