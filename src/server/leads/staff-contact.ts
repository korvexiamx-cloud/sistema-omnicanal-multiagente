import { and, count, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { canDropStaffLead } from "@/lib/staff-lead";
import { findStaffProfessional } from "@/server/staff/identify";

/**
 * Si el contacto es del equipo (modo staff: su ID de canal o teléfono coincide con una persona del equipo), NO tiene
 * trato: no se le crea y no aparece en el pipeline. Sus seguimientos quedan pausados (una persona del equipo no es
 * un prospecto). Si ya tenía un trato vacío se quita; uno con monto, servicios o cobros se conserva.
 *
 * Devuelve true si es del equipo (quien llama no crea ni actualiza el trato). Nunca lanza: jamás debe tumbar la
 * ingesta de un mensaje.
 */
export async function handleStaffContact(organizationId: string, contactId: string): Promise<boolean> {
  try {
    const db = getDb();
    const contact = await db
      .select({ channel: schema.contact.channel, waIdentity: schema.contact.waIdentity, phone: schema.contact.phone })
      .from(schema.contact)
      .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)))
      .limit(1)
      .then((r) => r[0]);
    if (!contact || !(await findStaffProfessional(organizationId, contact))) return false;

    await db
      .update(schema.conversation)
      .set({ followupsPausedAt: new Date() })
      .where(scoped(schema.conversation.organizationId, organizationId, eq(schema.conversation.contactId, contactId)));

    const lead = await db
      .select({ id: schema.lead.id, amountCents: schema.lead.amountCents, stageKind: schema.pipelineStage.kind })
      .from(schema.lead)
      .innerJoin(schema.pipelineStage, eq(schema.pipelineStage.id, schema.lead.stageId))
      .where(scoped(schema.lead.organizationId, organizationId, eq(schema.lead.contactId, contactId)))
      .limit(1)
      .then((r) => r[0]);
    if (lead) {
      const [items, links] = await Promise.all([
        db
          .select({ n: count() })
          .from(schema.leadItem)
          .where(scoped(schema.leadItem.organizationId, organizationId, eq(schema.leadItem.contactId, contactId)))
          .then((r) => r[0]?.n ?? 0),
        db
          .select({ n: count() })
          .from(schema.paymentLink)
          .where(and(eq(schema.paymentLink.organizationId, organizationId), eq(schema.paymentLink.leadId, lead.id)))
          .then((r) => r[0]?.n ?? 0),
      ]);
      if (canDropStaffLead({ amountCents: lead.amountCents, items, paymentLinks: links, stageKind: lead.stageKind })) {
        await db
          .delete(schema.lead)
          .where(scoped(schema.lead.organizationId, organizationId, eq(schema.lead.id, lead.id)));
      }
    }
    return true;
  } catch (err) {
    console.error(`[staff] no se pudo atender al contacto del equipo: ${err}`);
    return false;
  }
}
