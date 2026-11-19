import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { pagosEnabled } from "@/server/payments/flag";
import { getStripeCredentialsByOrg } from "@/server/payments/credentials";
import { sendPaymentLink } from "@/server/payments/links";
import { conceptFromFicha, resolveChargeCents } from "@/server/payments/auto-send-plan";
import { loadFixedMessages, loadHiddenFixed } from "@/server/agenda/messages";
import { fixedMessageExtras, sendAttachmentFiles } from "@/server/ai/attachment-delivery";
import { getAgent } from "@/server/agents/resolve";
import { contactFirstName, fixedMessage } from "@/lib/fixed-messages";
import { DEFAULT_CURRENCY, formatMoneyCents } from "@/lib/money";

/**
 * Envío automático del link al ENTRAR a la etapa configurada (Ajustes →
 * Pagos). Lo decide el CÓDIGO de punta a punta, sin modelo, y sirve para cualquier giro:
 *  - monto: el del trato; si no trae, el precio del artículo del catálogo con el nombre que dice la ficha del trato
 *    (servicio, producto, paquete…). Sin ninguno de los dos no manda nada: nunca inventa un precio.
 *  - concepto: lo que dice la ficha (o «Pago de tu pedido»).
 *  - texto: el mensaje del negocio (Comportamiento → Mensajes fijos) con el monto y el concepto.
 *  - no repite: si ya hay un link pendiente por el mismo monto, no manda otro.
 *  - si el negocio lo pidió, la conversación pasa a una persona al mandar el link.
 *
 * Best-effort a propósito, igual que `reportStageChange` (016): se llama DESPUÉS del commit del movimiento, y su
 * fallo jamás puede deshacer ni bloquear el movimiento del lead, que ya está en firme.
 */
export async function maybeAutoSendPaymentLink(input: {
  organizationId: string;
  leadId: string;
  contactId: string;
  toStageId: string;
}): Promise<void> {
  if (!pagosEnabled()) return;
  const creds = await getStripeCredentialsByOrg(input.organizationId);
  if (!creds || creds.autoSendStageId !== input.toStageId) return;

  const db = getDb();
  const lead = await db
    .select({ amountCents: schema.lead.amountCents, currency: schema.lead.currency })
    .from(schema.lead)
    .where(eq(schema.lead.id, input.leadId))
    .limit(1)
    .then((r) => r[0]);
  if (!lead) return;
  // La ficha (lo que el cliente va a comprar) vive en el contacto.
  const contactRow = await db
    .select({ ficha: schema.contact.ficha, name: schema.contact.name })
    .from(schema.contact)
    .where(eq(schema.contact.id, input.contactId))
    .limit(1)
    .then((r) => r[0] ?? null);
  const ficha = contactRow?.ficha ?? null;
  const nombre = contactFirstName(contactRow?.name);

  const concept = conceptFromFicha(ficha);
  const catalog = lead.amountCents
    ? []
    : await db
        .select()
        .from(schema.catalogItem)
        .where(eq(schema.catalogItem.organizationId, input.organizationId));
  const charge = resolveChargeCents({
    leadAmountCents: lead.amountCents,
    leadCurrency: lead.currency,
    concept,
    catalog,
    defaultCurrency: DEFAULT_CURRENCY,
  });
  if (!charge) return; // sin monto que resolver: no hay qué cobrar

  // La conversación real más reciente del contacto (no la primera que aparezca).
  const conversation = await db
    .select({ id: schema.conversation.id, channel: schema.conversation.channel })
    .from(schema.conversation)
    .where(and(eq(schema.conversation.contactId, input.contactId), eq(schema.conversation.isTest, false)))
    .orderBy(desc(schema.conversation.updatedAt))
    .limit(1)
    .then((r) => r[0]);
  if (!conversation) return; // el contacto nunca tuvo conversación real

  // No se manda otro link igual mientras el anterior siga pendiente.
  const pending = await db
    .select({ id: schema.paymentLink.id })
    .from(schema.paymentLink)
    .where(
      and(
        eq(schema.paymentLink.leadId, input.leadId),
        eq(schema.paymentLink.status, "created"),
        eq(schema.paymentLink.amountCents, charge.amountCents)
      )
    )
    .limit(1);
  if (pending[0]) return;

  try {
    const msgs = await loadFixedMessages(input.organizationId, { conversationId: conversation.id });
    // Si el negocio quitó este mensaje de Mensajes fijos, el link sale solo (sin texto antes).
    const hidden = (await loadHiddenFixed(input.organizationId, { conversationId: conversation.id })).includes(
      "payment_link_intro"
    );
    const intro = hidden
      ? ""
      : fixedMessage(msgs, "payment_link_intro", {
          nombre,
          monto: formatMoneyCents(charge.amountCents, charge.currency) ?? "",
          concepto: concept ? `por ${concept}` : "",
        });
    // Adjuntos del mensaje fijo (p. ej. una imagen con los pasos para pagar): las líneas van tras el link y los
    // archivos salen detrás; sin adjuntos, nada cambia.
    const extras = await fixedMessageExtras({
      organizationId: input.organizationId,
      channel: conversation.channel,
      id: "payment_link_intro",
    });
    const result = await sendPaymentLink({
      organizationId: input.organizationId,
      conversationId: conversation.id,
      leadId: input.leadId,
      amountCents: charge.amountCents,
      currency: charge.currency,
      description: concept ?? "Pago de tu pedido",
      catalogItemId: charge.catalogItemId,
      intro,
      outro: extras.lines.join("\n\n"),
    });
    if (!result.ok) return;
    if (extras.files.length > 0) {
      await sendAttachmentFiles({ organizationId: input.organizationId, conversationId: conversation.id, files: extras.files });
    }
    const wantsHandoff = Boolean(
      (await getAgent(input.organizationId, { channel: conversation.channel }))?.handoffOnPaymentLink
    );
    if (wantsHandoff) {
      // Import dinámico: el pipeline importa este módulo.
      const { applyHandoff } = await import("@/server/ai/pipeline");
      await applyHandoff(conversation.id, input.organizationId, "pago");
    }
  } catch (err) {
    console.error("[pagos] envío automático falló:", err);
  }
}
