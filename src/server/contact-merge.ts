import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { upsertFicha } from "@/server/bot/ficha";

type MergeResult =
  | { ok: true; movedMessages: number }
  | { ok: false; code: "not_found" | "same_contact" | "different_channel"; message: string };

/**
 * Fusión MANUAL de dos contactos: todo lo del duplicado pasa al principal y el
 * duplicado se borra. Nunca corre sola — la dispara una persona desde el CRM.
 *
 * Solo entre contactos del MISMO canal: la conversación de un contacto sale por
 * su canal, así que mezclar WhatsApp con Instagram haría que las respuestas
 * salieran por el canal equivocado.
 *
 * Todo ocurre en una transacción: o se fusiona completo o no se toca nada.
 */
export async function mergeContacts(
  organizationId: string,
  primaryId: string,
  duplicateId: string
): Promise<MergeResult> {
  if (primaryId === duplicateId) {
    return { ok: false, code: "same_contact", message: "Elige dos contactos distintos" };
  }
  const db = getDb();
  // La ficha solo se escribe por `upsertFicha` (guardarraíl ficha-guard): lo del
  // duplicado que le falte al principal se pasa DESPUÉS de la transacción.
  let fichaToCarry: Record<string, unknown> = {};
  const result = await db.transaction(async (tx): Promise<MergeResult> => {
    const rows = await tx
      .select()
      .from(schema.contact)
      .where(
        and(
          eq(schema.contact.organizationId, organizationId),
          inArray(schema.contact.id, [primaryId, duplicateId])
        )
      )
      .for("update");
    const primary = rows.find((r) => r.id === primaryId);
    const dup = rows.find((r) => r.id === duplicateId);
    if (!primary || !dup) {
      return { ok: false, code: "not_found", message: "Contacto no encontrado" };
    }
    if (primary.channel !== dup.channel) {
      return {
        ok: false,
        code: "different_channel",
        message: "Solo se pueden fusionar contactos del mismo canal",
      };
    }

    fichaToCarry = Object.fromEntries(
      Object.entries(dup.ficha ?? {}).filter(([k]) => !(primary.ficha && k in primary.ficha))
    );

    // Etiquetas: las del duplicado se suman (la llave primaria evita repetir).
    await tx.execute(sql`
      insert into contact_tag (contact_id, tag_id)
      select ${primaryId}, tag_id from contact_tag where contact_id = ${duplicateId}
      on conflict do nothing`);
    await tx.execute(sql`delete from contact_tag where contact_id = ${duplicateId}`);

    // Tarjetas de lealtad: única por (programa, contacto). Si ambos tienen la del mismo programa, los sellos y ciclos se
    // SUMAN en la del principal (lo que el cliente ya juntó no se pierde) y la del duplicado se borra.
    await tx.execute(sql`
      update loyalty_card p set
        stamps = p.stamps + d.stamps,
        cycles = p.cycles + d.cycles,
        redeemed = (select coalesce(jsonb_agg(distinct v), '[]'::jsonb)
                    from jsonb_array_elements(p.redeemed || d.redeemed) v),
        last_stamp_at = greatest(p.last_stamp_at, d.last_stamp_at)
      from loyalty_card d
      where p.contact_id = ${primaryId} and d.contact_id = ${duplicateId} and p.program_id = d.program_id`);
    await tx.execute(sql`
      delete from loyalty_card d
      where d.contact_id = ${duplicateId}
        and exists (select 1 from loyalty_card p where p.contact_id = ${primaryId} and p.program_id = d.program_id)`);

    // Tablas que cuelgan del contacto. Antes solo se pasaban unas pocas y el resto se BORRABA en cascada al eliminar al
    // duplicado (cobros manuales, historial de servicios, consultas, tarjetas) o quedaba sin contacto (tickets,
    // facturas, informes).
    for (const table of [
      "task",
      "booking",
      "catalog_item_sale",
      "manual_payment",
      "lead_item",
      "agent_consultation",
      "contact_block_event",
      "loyalty_card",
      "invoice",
      "ticket",
      "report_entry",
    ]) {
      await tx.execute(
        sql`update ${sql.identifier(table)} set contact_id = ${primaryId} where contact_id = ${duplicateId}`
      );
    }
    // Destinatarios de campañas: único por (campaña, contacto).
    await tx.execute(sql`
      delete from bulk_message_recipient d
      where d.contact_id = ${duplicateId}
        and exists (select 1 from bulk_message_recipient p
                    where p.campaign_id = d.campaign_id and p.contact_id = ${primaryId})`);
    await tx.execute(
      sql`update bulk_message_recipient set contact_id = ${primaryId} where contact_id = ${duplicateId}`
    );

    // Lead: uno por contacto. Se queda el del principal; si no tiene, el del duplicado.
    const [pl] = await tx.select().from(schema.lead).where(eq(schema.lead.contactId, primaryId));
    const [dl] = await tx.select().from(schema.lead).where(eq(schema.lead.contactId, duplicateId));
    await tx.execute(
      sql`update lead_stage_event set contact_id = ${primaryId} where contact_id = ${duplicateId}`
    );
    if (dl && !pl) {
      await tx.update(schema.lead).set({ contactId: primaryId }).where(eq(schema.lead.id, dl.id));
    } else if (dl && pl) {
      for (const table of ["lead_stage_event", "booking", "payment_link"]) {
        await tx.execute(
          sql`update ${sql.identifier(table)} set lead_id = ${pl.id} where lead_id = ${dl.id}`
        );
      }
      await tx
        .update(schema.lead)
        .set({
          amountCents: pl.amountCents ?? dl.amountCents,
          currency: pl.amountCents != null ? pl.currency : (dl.currency ?? pl.currency),
          priority: pl.priority ?? dl.priority,
        })
        .where(eq(schema.lead.id, pl.id));
      await tx.delete(schema.lead).where(eq(schema.lead.id, dl.id));
    }

    // Conversación: una real por contacto. Si ambos tienen, los mensajes del
    // duplicado pasan a la del principal y la del duplicado se elimina.
    let movedMessages = 0;
    const [pc] = await tx
      .select()
      .from(schema.conversation)
      .where(and(eq(schema.conversation.contactId, primaryId), eq(schema.conversation.isTest, false)));
    const [dc] = await tx
      .select()
      .from(schema.conversation)
      .where(and(eq(schema.conversation.contactId, duplicateId), eq(schema.conversation.isTest, false)));
    if (dc && !pc) {
      await tx
        .update(schema.conversation)
        .set({ contactId: primaryId })
        .where(eq(schema.conversation.id, dc.id));
    } else if (dc && pc) {
      const moved = await tx
        .update(schema.message)
        .set({ conversationId: pc.id })
        .where(eq(schema.message.conversationId, dc.id))
        .returning({ id: schema.message.id });
      movedMessages = moved.length;
      // Únicos por conversación: una consulta abierta a la vez y una tarjeta de profesional por persona. Si el principal ya
      // tiene la suya, la del duplicado se cierra / se descarta antes de pasar el resto.
      await tx.execute(sql`
        update agent_consultation d set status = 'closed'
        where d.conversation_id = ${dc.id} and d.status = 'open'
          and exists (select 1 from agent_consultation p where p.conversation_id = ${pc.id} and p.status = 'open')`);
      await tx.execute(sql`
        delete from professional_card_sent d
        where d.conversation_id = ${dc.id}
          and exists (select 1 from professional_card_sent p
                      where p.conversation_id = ${pc.id} and p.professional_id = d.professional_id)`);
      for (const table of [
        "bulk_message_recipient",
        "booking",
        "offered_slot",
        "payment_link",
        "agent_test_case",
        "agent_consultation",
        "professional_card_sent",
        "ticket",
        "task",
      ]) {
        await tx.execute(
          sql`update ${sql.identifier(table)} set conversation_id = ${pc.id} where conversation_id = ${dc.id}`
        );
      }
      const latest = (a: Date | null, b: Date | null) => (a && b ? (a > b ? a : b) : (a ?? b));
      await tx
        .update(schema.conversation)
        .set({
          lastMessageAt: latest(pc.lastMessageAt, dc.lastMessageAt),
          lastInboundAt: latest(pc.lastInboundAt, dc.lastInboundAt),
          lastOutboundAt: latest(pc.lastOutboundAt, dc.lastOutboundAt),
          unreadCount: pc.unreadCount + dc.unreadCount,
          updatedAt: new Date(),
        })
        .where(eq(schema.conversation.id, pc.id));
      await tx.delete(schema.conversation).where(eq(schema.conversation.id, dc.id));
    }

    // Datos del contacto: el principal manda; solo se rellenan sus huecos.
    const notes = [primary.notes, dup.notes].filter(Boolean).join("\n---\n") || null;
    await tx
      .update(schema.contact)
      .set({
        phone: primary.phone ?? dup.phone,
        waUserId: primary.waUserId ?? dup.waUserId,
        notes,
        updatedAt: new Date(),
      })
      .where(eq(schema.contact.id, primaryId));

    await tx.delete(schema.contact).where(eq(schema.contact.id, duplicateId));
    return { ok: true, movedMessages };
  });
  if (result.ok && Object.keys(fichaToCarry).length > 0) {
    await upsertFicha({ organizationId, contactId: primaryId, ficha: fichaToCarry }).catch(
      (err) => console.error(`[merge] no se pudo pasar la ficha: ${err}`)
    );
  }
  return result;
}
