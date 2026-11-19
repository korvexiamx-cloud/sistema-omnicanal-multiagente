import { and, asc, eq, inArray } from "drizzle-orm";
import { getOrganizationServiceStatus } from "@/server/admin/clients";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { countVariables } from "@/lib/templates";
import { getOrCreateConversation } from "@/server/inbox/ingest";
import { isWindowOpen } from "@/server/inbox/window";
import { SendError } from "@/server/inbox/send";
import { publish } from "@/server/events/bus";
import {
  sendTemplate,
  TemplateError,
} from "@/server/whatsapp/templates";

export class BulkMessageError extends Error {
  code: "not_found" | "invalid" | "no_recipients";
  constructor(code: BulkMessageError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

/** Máximo de destinatarios por campaña: un tope defensivo, no un límite de producto. */
const MAX_RECIPIENTS = 2000;
/** Pausa entre envíos: sencillo y suficiente para no ráfagar la Graph API (sin cola externa). */
const SEND_DELAY_MS = 350;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type CampaignProgress = {
  campaignId: string;
  status: "running" | "done" | "cancelled";
  total: number;
  sent: number;
  failed: number;
  skipped: number;
};

function publishProgress(organizationId: string, p: CampaignProgress) {
  publish(organizationId, {
    type: "bulk.progress",
    data: {
      campaignId: p.campaignId,
      status: p.status,
      total: p.total,
      sent: p.sent,
      failed: p.failed,
      skipped: p.skipped,
    },
  });
}

/**
 * Crea la campaña (snapshot de destinatarios) y la corre entera, in-process,
 * en la misma llamada — no hay cola externa (Constitución II). El caller
 * (la ruta API) la lanza sin esperar la promesa completa; el progreso se seguirá
 * por SSE (`bulk.progress`) y por `GET /api/bulk-messages/:id`.
 */
export async function createAndRunCampaign(input: {
  organizationId: string;
  createdByUserId: string;
  templateId: string;
  name: string;
  /** Ids de contacto elegidos a mano. */
  contactIds?: string[];
  /** Nombres de etapa del pipeline: se agregan todos los contactos con lead ahí. */
  stageNames?: string[];
  variables?: string[];
}): Promise<{ campaignId: string }> {
  const db = getDb();

  const templates = await db
    .select()
    .from(schema.template)
    .where(
      scoped(
        schema.template.organizationId,
        input.organizationId,
        eq(schema.template.id, input.templateId)
      )
    )
    .limit(1);
  const template = templates[0];
  if (!template) throw new BulkMessageError("not_found", "Plantilla no encontrada");
  if (template.status !== "approved") {
    throw new BulkMessageError(
      "invalid",
      "Solo se pueden mandar campañas con una plantilla aprobada por Meta"
    );
  }
  const variableCount = countVariables(template.body);
  const values = (input.variables ?? []).slice(0, variableCount).map((v) => v.trim());
  if (values.length < variableCount || values.some((v) => !v)) {
    throw new BulkMessageError(
      "invalid",
      variableCount === 1
        ? "La plantilla requiere el valor de {{1}}"
        : `La plantilla requiere ${variableCount} valores para {{1}}..{{${variableCount}}}`
    );
  }

  // Resuelve destinatarios: selección manual + todo lead en las etapas pedidas,
  // sin duplicar (un contacto puede venir de ambas fuentes a la vez).
  const contactIds = new Set(input.contactIds ?? []);
  if (input.stageNames?.length) {
    const rows = await db
      .select({ contactId: schema.lead.contactId })
      .from(schema.lead)
      .innerJoin(schema.pipelineStage, eq(schema.pipelineStage.id, schema.lead.stageId))
      .where(
        and(
          eq(schema.lead.organizationId, input.organizationId),
          inArray(schema.pipelineStage.name, input.stageNames)
        )
      );
    for (const r of rows) contactIds.add(r.contactId);
  }
  if (contactIds.size === 0) {
    throw new BulkMessageError("no_recipients", "Selecciona al menos un contacto o una etapa");
  }
  if (contactIds.size > MAX_RECIPIENTS) {
    throw new BulkMessageError(
      "invalid",
      `Como mucho ${MAX_RECIPIENTS} destinatarios por campaña; esta selección trae ${contactIds.size}`
    );
  }

  // Opt-in (política del negocio, no de Meta): solo contactos que YA
  // escribieron alguna vez, es decir que tienen al menos una conversación
  // real (no de prueba) en este CRM. Un alta manual sin conversación previa
  // se queda fuera de la campaña.
  const contacts = await db
    .select({ id: schema.contact.id, phone: schema.contact.phone, waUserId: schema.contact.waUserId, blockedAt: schema.contact.blockedAt })
    .from(schema.contact)
    .where(
      scoped(
        schema.contact.organizationId,
        input.organizationId,
        inArray(schema.contact.id, Array.from(contactIds))
      )
    );
  const optedInConvs = await db
    .select({ contactId: schema.conversation.contactId })
    .from(schema.conversation)
    .where(
      and(
        eq(schema.conversation.organizationId, input.organizationId),
        eq(schema.conversation.isTest, false),
        inArray(schema.conversation.contactId, Array.from(contactIds))
      )
    );
  const optedIn = new Set(optedInConvs.map((r) => r.contactId));
  // Los contactos bloqueados en el CRM nunca entran a una campaña.
  const recipients = contacts.filter((c) => optedIn.has(c.id) && !c.blockedAt);
  if (recipients.length === 0) {
    throw new BulkMessageError(
      "no_recipients",
      "Ninguno de los contactos seleccionados ha escrito antes: no se les puede incluir en la campaña"
    );
  }

  const campaignId = newId("bulkMessageCampaign");
  await db.insert(schema.bulkMessageCampaign).values({
    id: campaignId,
    organizationId: input.organizationId,
    templateId: template.id,
    name: input.name,
    status: "running",
    createdByUserId: input.createdByUserId,
    totalCount: recipients.length,
  });
  await db.insert(schema.bulkMessageRecipient).values(
    recipients.map((c) => ({
      id: newId("bulkMessageRecipient"),
      organizationId: input.organizationId,
      campaignId,
      contactId: c.id,
      variables: values,
      status: "pending" as const,
    }))
  );

  // No se espera esta promesa desde la ruta: el progreso se sigue por SSE.
  void runCampaign(campaignId).catch((err) => {
    console.error("[bulk-messages] la campaña se cayó a media corrida:", err);
  });

  return { campaignId };
}

/** Corre (o retoma) una campaña: manda la plantilla a cada destinatario pendiente, uno a la vez. */
async function runCampaign(campaignId: string): Promise<void> {
  const db = getDb();
  const campaigns = await db
    .select()
    .from(schema.bulkMessageCampaign)
    .where(eq(schema.bulkMessageCampaign.id, campaignId))
    .limit(1);
  const campaign = campaigns[0];
  if (!campaign || campaign.status !== "running") return;
  // Sin plan (o suspendido): no se envía nada; los destinatarios siguen pendientes.
  const service = await getOrganizationServiceStatus(campaign.organizationId);
  if (!service || service.status === "suspended" || service.planLocked) return;

  const pending = await db
    .select({ recipient: schema.bulkMessageRecipient, contact: schema.contact })
    .from(schema.bulkMessageRecipient)
    .innerJoin(schema.contact, eq(schema.contact.id, schema.bulkMessageRecipient.contactId))
    .where(
      and(
        eq(schema.bulkMessageRecipient.campaignId, campaignId),
        eq(schema.bulkMessageRecipient.status, "pending")
      )
    )
    .orderBy(asc(schema.bulkMessageRecipient.id));

  for (const { recipient, contact } of pending) {
    // La campaña pudo cancelarse a media corrida.
    const fresh = await db
      .select({ status: schema.bulkMessageCampaign.status })
      .from(schema.bulkMessageCampaign)
      .where(eq(schema.bulkMessageCampaign.id, campaignId))
      .limit(1);
    if (fresh[0]?.status !== "running") break;
    const svc = await getOrganizationServiceStatus(campaign.organizationId);
    if (!svc || svc.status === "suspended" || svc.planLocked) break;

    await sendOneRecipient(campaign.organizationId, campaign.templateId, recipient, contact);
    await sleep(SEND_DELAY_MS);

    const counts = await countByStatus(campaignId);
    publishProgress(campaign.organizationId, {
      campaignId,
      status: "running",
      total: campaign.totalCount,
      ...counts,
    });
  }

  const counts = await countByStatus(campaignId);
  const finalRows = await db
    .select({ status: schema.bulkMessageCampaign.status })
    .from(schema.bulkMessageCampaign)
    .where(eq(schema.bulkMessageCampaign.id, campaignId))
    .limit(1);
  if (finalRows[0]?.status !== "running") return; // se canceló durante el loop

  await db
    .update(schema.bulkMessageCampaign)
    .set({
      status: "done",
      sentCount: counts.sent,
      failedCount: counts.failed,
      skippedCount: counts.skipped,
      finishedAt: new Date(),
    })
    .where(eq(schema.bulkMessageCampaign.id, campaignId));

  publishProgress(campaign.organizationId, {
    campaignId,
    status: "done",
    total: campaign.totalCount,
    ...counts,
  });
}

async function countByStatus(campaignId: string) {
  const rows = await getDb()
    .select({ status: schema.bulkMessageRecipient.status })
    .from(schema.bulkMessageRecipient)
    .where(eq(schema.bulkMessageRecipient.campaignId, campaignId));
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  for (const r of rows) {
    if (r.status === "sent") sent++;
    else if (r.status === "failed") failed++;
    else if (r.status === "skipped") skipped++;
  }
  return { sent, failed, skipped };
}

async function sendOneRecipient(
  organizationId: string,
  templateId: string,
  recipient: typeof schema.bulkMessageRecipient.$inferSelect,
  contact: typeof schema.contact.$inferSelect
): Promise<void> {
  const db = getDb();
  const markSkipped = (message: string) =>
    db
      .update(schema.bulkMessageRecipient)
      .set({ status: "skipped", errorMessage: message })
      .where(eq(schema.bulkMessageRecipient.id, recipient.id));
  const markFailed = (message: string) =>
    db
      .update(schema.bulkMessageRecipient)
      .set({ status: "failed", errorMessage: message })
      .where(eq(schema.bulkMessageRecipient.id, recipient.id));

  if (!contact.phone && !contact.waUserId) {
    await markSkipped("El contacto no tiene teléfono ni identidad de WhatsApp");
    return;
  }

  const existing = await db
    .select({
      id: schema.conversation.id,
      lastInboundAt: schema.conversation.lastInboundAt,
      followupsPausedAt: schema.conversation.followupsPausedAt,
    })
    .from(schema.conversation)
    .where(
      and(
        eq(schema.conversation.organizationId, organizationId),
        eq(schema.conversation.contactId, contact.id),
        eq(schema.conversation.isTest, false)
      )
    )
    .limit(1);

  // Quien pidió que no le escribieran (o dijo que ya no le interesa) tiene los seguimientos pausados: una difusión
  // masiva tampoco le llega. Se revisa AQUÍ, al enviar, porque pudo pedirlo después de armar la campaña.
  if (existing[0]?.followupsPausedAt) {
    await markSkipped("Pidió que no le escribieran (seguimientos pausados): no se le manda la campaña");
    return;
  }

  // Gastar una plantilla con la ventana abierta es tirar dinero y reputación
  // de plantilla: se salta, igual que en el envío individual.
  if (existing[0] && isWindowOpen(existing[0].lastInboundAt)) {
    await markSkipped(
      "Te escribió hace menos de 24 h: contéstale directo desde la Bandeja, sin plantilla"
    );
    return;
  }

  const conversation = existing[0] ?? (await getOrCreateConversation(organizationId, contact.id));

  try {
    const result = await sendTemplate({
      organizationId,
      conversationId: conversation.id,
      templateId,
      variables: (recipient.variables as string[] | null) ?? [],
    });
    await db
      .update(schema.bulkMessageRecipient)
      .set({
        status: "sent",
        conversationId: conversation.id,
        messageId: result.messageId,
        sentAt: new Date(),
      })
      .where(eq(schema.bulkMessageRecipient.id, recipient.id));
  } catch (err) {
    if (err instanceof TemplateError || err instanceof SendError) {
      await markFailed(err.message);
      return;
    }
    await markFailed("Error inesperado al enviar");
    console.error("[bulk-messages] envío falló:", err);
  }
}

export async function cancelCampaign(organizationId: string, campaignId: string): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .update(schema.bulkMessageCampaign)
    .set({ status: "cancelled", finishedAt: new Date() })
    .where(
      and(
        eq(schema.bulkMessageCampaign.organizationId, organizationId),
        eq(schema.bulkMessageCampaign.id, campaignId),
        eq(schema.bulkMessageCampaign.status, "running")
      )
    )
    .returning({ id: schema.bulkMessageCampaign.id });
  return rows.length > 0;
}
