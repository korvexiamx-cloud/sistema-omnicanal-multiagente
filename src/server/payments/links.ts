import { notifyPaymentReceived } from "@/server/notify/events";
import { getAgentForConversation } from "@/server/agents/resolve";
import { and, asc, desc, eq, gte, inArray, isNull, ne, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { moveLeadToStage } from "@/server/leads/stage-history";
import {
  getAdapter,
  ProviderError,
  PROVIDER_LABEL,
  resolveProvider,
  type PaymentProviderId,
} from "@/server/payments/providers";
import { sellCatalogItem } from "@/server/catalog/sell";
import { sendText } from "@/server/inbox/send";
import { issuePaymentReceipt } from "@/server/invoices/receipt";
import { getProfile as getInvoiceProfile } from "@/server/invoices/service";
import { formatMoneyCents } from "@/lib/money";

/** Un cobro idéntico pedido de nuevo dentro de este lapso reutiliza el link pendiente (ver `sendPaymentLink`). */
const REUSE_PENDING_LINK_MS = 30 * 60_000;

type SendPaymentLinkResult =
  | { ok: true; url: string }
  | { ok: false; error: "provider_error" | "reconnect_required"; detail: string };

/**
 * Crea el link en Stripe, lo persiste y lo manda por el mismo canal de la
 * conversación. El monto queda CONGELADO en el link (issue de diseño: si el
 * trato cambia de precio después, el link ya mandado no debe cambiar bajo
 * los pies del cliente — para eso se manda uno nuevo).
 */
export async function sendPaymentLink(input: {
  organizationId: string;
  conversationId: string;
  leadId: string;
  /** Con qué proveedor cobrar; sin él, el predeterminado del negocio (o el primero conectado). */
  provider?: PaymentProviderId;
  amountCents: number;
  currency: string;
  description: string;
  /** Artículo del catálogo que se cobra, si el código lo resolvió por el catálogo (al pagarse se registra su venta). */
  catalogItemId?: string;
  /** Se antepone al link (p. ej. la frase del agente); vacío = solo el link. */
  intro?: string;
  /** Va DESPUÉS del link (p. ej. las líneas de los adjuntos del mensaje fijo); vacío = nada. */
  outro?: string;
}): Promise<SendPaymentLinkResult> {
  const db = getDb();
  const provider = input.provider ?? (await resolveProvider(input.organizationId));
  const adapter = provider ? getAdapter(provider) : null;
  if (!provider || !adapter) {
    return { ok: false, error: "provider_error", detail: "No hay un método de cobro conectado" };
  }

  // Idempotencia: el mismo cobro (mismo trato, monto, moneda y artículo) pedido de nuevo en pocos minutos —«mándame el
  // link» repetido, un turno que se reintenta tras fallar el envío, dos movimientos de etapa casi a la vez— reutiliza
  // el link que ya está pendiente en vez de crear otro pagable. El candado serializa los pedidos del mismo trato.
  const catalogItemId = input.catalogItemId ?? null;
  let linkUrl: string;
  try {
    linkUrl = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`paylink|${input.organizationId}|${input.leadId}`}))`);
      const [pending] = await tx
        .select({ url: schema.paymentLink.url })
        .from(schema.paymentLink)
        .where(
          scoped(
            schema.paymentLink.organizationId,
            input.organizationId,
            eq(schema.paymentLink.leadId, input.leadId),
            eq(schema.paymentLink.status, "created"),
            eq(schema.paymentLink.provider, provider),
            eq(schema.paymentLink.amountCents, input.amountCents),
            eq(schema.paymentLink.currency, input.currency),
            catalogItemId === null
              ? isNull(schema.paymentLink.catalogItemId)
              : eq(schema.paymentLink.catalogItemId, catalogItemId),
            gte(schema.paymentLink.createdAt, new Date(Date.now() - REUSE_PENDING_LINK_MS))
          )
        )
        .orderBy(desc(schema.paymentLink.createdAt))
        .limit(1);
      if (pending) return pending.url;

      const paymentLinkId = newId("paymentLink");
      const created = await adapter.createLink({
        organizationId: input.organizationId,
        leadId: input.leadId,
        paymentLinkId,
        amountCents: input.amountCents,
        currency: input.currency,
        description: input.description,
      });
      await tx.insert(schema.paymentLink).values({
        id: paymentLinkId,
        organizationId: input.organizationId,
        leadId: input.leadId,
        conversationId: input.conversationId,
        stripePaymentLinkId: created.externalId,
        provider,
        url: created.url,
        amountCents: input.amountCents,
        currency: input.currency,
        catalogItemId,
        status: "created",
      });
      return created.url;
    });
  } catch (err) {
    if (err instanceof ProviderError && err.reconnectRequired) {
      return { ok: false, error: "reconnect_required", detail: err.message };
    }
    return {
      ok: false,
      error: "provider_error",
      detail: (err as Error).message ?? `${PROVIDER_LABEL[provider]} no pudo crear el link`,
    };
  }

  const withIntro = input.intro ? `${input.intro}\n${linkUrl}` : linkUrl;
  const text = input.outro?.trim() ? `${withIntro}\n\n${input.outro.trim()}` : withIntro;
  await sendText({
    conversationId: input.conversationId,
    organizationId: input.organizationId,
    text,
    aiGenerated: true,
  });

  return { ok: true, url: linkUrl };
}

/**
 * Registra la venta del artículo cobrado (y descuenta su inventario) cuando el negocio tiene `autoRecordSales`.
 * Nunca lanza: el pago ya está confirmado y el cliente debe recibir su aviso aunque esto falle. Si el artículo se
 * agotó entre el cobro y el pago, la venta no se registra y solo queda un aviso en el log; el equipo igual recibe
 * el aviso normal de «pago recibido» (`notifyPaymentReceived`) y debe resolver ese caso a mano.
 */
async function recordCatalogSale(
  organizationId: string,
  link: typeof schema.paymentLink.$inferSelect
): Promise<void> {
  try {
    const db = getDb();
    const [org] = await db
      .select({ autoRecordSales: schema.organization.autoRecordSales })
      .from(schema.organization)
      .where(eq(schema.organization.id, organizationId))
      .limit(1);
    if (!org?.autoRecordSales || !link.catalogItemId) return;
    const [conv] = await db
      .select({ contactId: schema.conversation.contactId })
      .from(schema.conversation)
      .where(scoped(schema.conversation.organizationId, organizationId, eq(schema.conversation.id, link.conversationId)))
      .limit(1);
    if (!conv) return;
    const sold = await sellCatalogItem({
      organizationId,
      catalogItemId: link.catalogItemId,
      contactId: conv.contactId,
      soldByUserId: null,
      notes: "Pago confirmado por link",
    });
    if (!sold.ok) {
      console.warn(`[ventas] pago ${link.id} confirmado pero no se registró la venta: ${sold.code}`);
    }
  } catch (err) {
    console.error("[ventas] no se pudo registrar la venta del pago:", err);
  }
}

/**
 * Webhook `checkout.session.completed`: marca el link pagado y mueve el lead
 * a la primera etapa "ganada" de la organización — `source: "sistema"`
 * porque no lo movió ni el dueño ni el agente conversacional, sino la
 * confirmación de pago misma.
 */
export async function markPaymentLinkPaid(
  organizationId: string,
  /** Id del cobro en el proveedor (payment link de Stripe, preferencia de Mercado Pago, orden de PayPal). */
  stripePaymentLinkId: string
): Promise<void> {
  const db = getDb();
  // Reclamo atómico: el webhook y la conciliación pueden llegar a la vez, y
  // solo UNO debe procesar el pago (un solo mensaje y un solo recibo).
  const claimed = await db
    .update(schema.paymentLink)
    .set({ status: "paid", paidAt: new Date() })
    .where(
      scoped(
        schema.paymentLink.organizationId,
        organizationId,
        eq(schema.paymentLink.stripePaymentLinkId, stripePaymentLinkId),
        ne(schema.paymentLink.status, "paid")
      )
    )
    .returning();
  const link = claimed[0];
  if (!link) return; // desconocido o ya procesado

  // Un link pagado ya no debe poder pagarse otra vez (el cliente lo reenvía o lo abre de nuevo): se desactiva en el
  // proveedor, sin esperar ni frenar el cierre si el proveedor falla.
  void deactivateExternal(organizationId, [{ externalId: stripePaymentLinkId, provider: link.provider }]).catch(() => undefined);

  // Aviso por Telegram al equipo (a quien atiende ese chat y a lo que el negocio haya elegido).
  const paidContact = await db
    .select({ contactId: schema.conversation.contactId })
    .from(schema.conversation)
    .where(eq(schema.conversation.id, link.conversationId))
    .limit(1)
    .then((r) => r[0] ?? null)
    .catch(() => null);
  if (paidContact) {
    void notifyPaymentReceived(organizationId, {
      contactId: paidContact.contactId,
      amountText: formatMoneyCents(link.amountCents, link.currency) ?? "un monto",
      how: "link",
    });
  }

  // Cierre de venta por código: si el negocio lo encendió y el cobro era de un artículo del catálogo, la venta se
  // registra y se descuenta su inventario. El reclamo atómico de arriba garantiza que ocurra una sola vez por pago.
  if (link.catalogItemId) await recordCatalogSale(organizationId, link);

  // El trato queda con el monto cobrado si aún no tenía uno capturado (un
  // monto que el dueño ya puso a mano no se pisa).
  await db
    .update(schema.lead)
    .set({ amountCents: link.amountCents, currency: link.currency })
    .where(and(eq(schema.lead.id, link.leadId), isNull(schema.lead.amountCents)));

  // ¿El negocio quiere que desde el pago lo atienda una persona? (Agente de IA → Comportamiento → «Cuando el cliente va a pagar»)
  const handoffOnPaid = await getAgentForConversation(organizationId, link.conversationId)
    .then((a) => Boolean(a?.handoffOnPaymentPaid))
    .catch(() => false);

  try {
    const amount = formatMoneyCents(link.amountCents, link.currency);
    const handoffNote = handoffOnPaid ? "\nUna persona del equipo te atenderá por este chat 🙌" : "";
    const confirmation = amount
      ? `¡Listo! Confirmamos tu pago de ${amount}. Gracias por tu compra 🎉${handoffNote}`
      : `¡Listo! Confirmamos tu pago. Gracias por tu compra 🎉${handoffNote}`;
    // Recibo del Facturador junto con la confirmación; si no se puede emitir
    // (sin contacto, fallo de BD), el cliente recibe la confirmación igual.
    // OPCIONAL (Facturador → «Generar un recibo automáticamente al procesarse un pago»), apagado por defecto.
    const autoReceipt = await getInvoiceProfile(organizationId)
      .then((p) => p.autoReceiptOnPayment)
      .catch(() => false);
    const receipt = autoReceipt
      ? await issuePaymentReceipt({
          organizationId,
          leadId: link.leadId,
          amountCents: link.amountCents,
          currency: link.currency,
          stripePaymentLinkId,
          providerLabel: PROVIDER_LABEL[link.provider],
        }).catch((err) => {
          console.error("[pagos] no se pudo emitir el recibo:", err);
          return null;
        })
      : null;
    await sendText({
      conversationId: link.conversationId,
      organizationId,
      text: receipt ? `${confirmation}\n\n${receipt.text}` : confirmation,
      aiGenerated: true,
    });
  } catch (err) {
    console.error("[pagos] no se pudo notificar la confirmación de pago:", err);
  }

  if (handoffOnPaid) {
    // Pagó y se confirmó: desde aquí lo atiende una persona (el agente deja de contestar). Import dinámico: el pipeline importa este módulo.
    try {
      const { applyHandoff } = await import("@/server/ai/pipeline");
      await applyHandoff(link.conversationId, organizationId, "pago");
    } catch (err) {
      console.error("[pagos] no se pudo pasar a una persona tras el pago:", err);
    }
  }

  const wonStage = await db
    .select({ id: schema.pipelineStage.id })
    .from(schema.pipelineStage)
    .where(
      and(
        eq(schema.pipelineStage.organizationId, organizationId),
        eq(schema.pipelineStage.kind, "won")
      )
    )
    .orderBy(asc(schema.pipelineStage.position))
    .limit(1);
  const stage = wonStage[0];
  if (!stage) return; // instancia sin etapa "ganada" configurada: el pago queda registrado igual

  try {
    await moveLeadToStage({
      organizationId,
      leadId: link.leadId,
      toStageId: stage.id,
      source: "sistema",
    });
  } catch (err) {
    // El pago ya está registrado, la venta anotada y el cliente avisado: que el trato no se mueva a «ganado» no debe
    // tumbar el webhook (antes lanzaba y el resto del cierre se perdía sin rastro). Queda en el log para revisarlo.
    console.error(`[pagos] pago ${link.id} confirmado pero no se pudo mover el trato a «ganado»:`, err);
  }
}

/**
 * Concilia con Stripe los cobros pendientes (de toda la organización o de un
 * lead): si Stripe ya los registra pagados, los marca igual que el webhook.
 * Red de seguridad del webhook — idempotente (`markPaymentLinkPaid` ignora un
 * link ya pagado) y nunca lanza: un hipo de Stripe no debe tumbar la pantalla
 * de Pagos ni el turno del agente.
 */
export async function reconcilePendingLinks(
  organizationId: string,
  by?: { leadId: string }
): Promise<void> {
  try {
    const pending = await getDb()
      .select({
        externalId: schema.paymentLink.stripePaymentLinkId,
        provider: schema.paymentLink.provider,
      })
      .from(schema.paymentLink)
      .where(
        scoped(
          schema.paymentLink.organizationId,
          organizationId,
          eq(schema.paymentLink.status, "created"),
          ...(by ? [eq(schema.paymentLink.leadId, by.leadId)] : [])
        )
      )
      .limit(20);
    for (const { externalId, provider } of pending) {
      try {
        const adapter = getAdapter(provider);
        if (!adapter || !(await adapter.isConnected(organizationId))) continue;
        if (await adapter.isPaid(organizationId, externalId)) {
          await markPaymentLinkPaid(organizationId, externalId);
        }
      } catch (err) {
        console.error(`[pagos] no se pudo conciliar el link con ${PROVIDER_LABEL[provider]}:`, err);
      }
    }
  } catch (err) {
    console.error("[pagos] error conciliando pagos pendientes:", err);
  }
}

type CancelPaymentLinkResult =
  | { ok: true }
  | {
      ok: false;
      error: "not_found" | "already_paid" | "cancel_first" | "provider_error";
      detail?: string;
    };

/** Desactiva en el proveedor; devuelve el error como texto en vez de lanzarlo. */
async function deactivateExternal(
  organizationId: string,
  items: { externalId: string; provider: PaymentProviderId }[]
): Promise<string | null> {
  for (const { externalId, provider } of items) {
    const adapter = getAdapter(provider);
    // Sin adaptador o sin conexión no hay nada que desactivar del lado del proveedor.
    if (!adapter || !(await adapter.isConnected(organizationId))) continue;
    try {
      await adapter.deactivate(organizationId, externalId);
    } catch (err) {
      if (err instanceof ProviderError && err.notFound) continue;
      return (err as Error).message ?? `${PROVIDER_LABEL[provider]} no pudo desactivar el link`;
    }
  }
  return null;
}

async function loadLink(organizationId: string, paymentLinkId: string) {
  const rows = await getDb()
    .select()
    .from(schema.paymentLink)
    .where(
      scoped(
        schema.paymentLink.organizationId,
        organizationId,
        eq(schema.paymentLink.id, paymentLinkId)
      )
    )
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Cancela un cobro pendiente: el link deja de funcionar en el proveedor (si el
 * cliente lo abre ya no puede pagar) y el registro queda como "cancelado".
 * Si el proveedor falla NO se marca cancelado: dejaría un link vivo que el CRM
 * da por muerto.
 */
export async function cancelPaymentLink(
  organizationId: string,
  paymentLinkId: string
): Promise<CancelPaymentLinkResult> {
  const link = await loadLink(organizationId, paymentLinkId);
  if (!link) return { ok: false, error: "not_found" };
  if (link.status === "paid") return { ok: false, error: "already_paid" };
  if (link.status === "cancelled") return { ok: true };

  const failure = await deactivateExternal(organizationId, [
    { externalId: link.stripePaymentLinkId, provider: link.provider },
  ]);
  if (failure) return { ok: false, error: "provider_error", detail: failure };

  await getDb()
    .update(schema.paymentLink)
    .set({ status: "cancelled" })
    .where(eq(schema.paymentLink.id, link.id));
  return { ok: true };
}

/**
 * Elimina el registro. Solo un cobro CANCELADO se puede eliminar: uno pendiente
 * tiene un link vivo que el cliente aún podría pagar (primero se cancela), y
 * uno pagado es dinero cobrado (borrarlo falsea Reportes).
 */
export async function deletePaymentLink(
  organizationId: string,
  paymentLinkId: string
): Promise<CancelPaymentLinkResult> {
  const link = await loadLink(organizationId, paymentLinkId);
  if (!link) return { ok: false, error: "not_found" };
  if (link.status === "paid") return { ok: false, error: "already_paid" };
  if (link.status === "created") return { ok: false, error: "cancel_first" };

  await getDb().delete(schema.paymentLink).where(eq(schema.paymentLink.id, link.id));
  return { ok: true };
}

/**
 * Antes de borrar un contacto o un lead: sus filas de `payment_link` se van
 * por cascada, pero el link de Stripe seguiría vivo y el cliente podría
 * pagarlo sin que el CRM se entere. Best-effort: un fallo de Stripe no debe
 * impedir borrar al contacto.
 */
export async function deactivatePendingLinks(
  organizationId: string,
  by: { contactId: string } | { leadId: string }
): Promise<void> {
  try {
    const db = getDb();
    let leadIds: string[];
    if ("leadId" in by) {
      leadIds = [by.leadId];
    } else {
      const leads = await db
        .select({ id: schema.lead.id })
        .from(schema.lead)
        .where(
          scoped(
            schema.lead.organizationId,
            organizationId,
            eq(schema.lead.contactId, by.contactId)
          )
        );
      leadIds = leads.map((l) => l.id);
    }
    if (leadIds.length === 0) return;
    const pending = await db
      .select({
        externalId: schema.paymentLink.stripePaymentLinkId,
        provider: schema.paymentLink.provider,
      })
      .from(schema.paymentLink)
      .where(
        scoped(
          schema.paymentLink.organizationId,
          organizationId,
          inArray(schema.paymentLink.leadId, leadIds),
          eq(schema.paymentLink.status, "created")
        )
      );
    const failure = await deactivateExternal(organizationId, pending);
    if (failure) console.error("[pagos] no se pudo desactivar el link en el proveedor:", failure);
  } catch (err) {
    console.error("[pagos] error desactivando links al borrar:", err);
  }
}
