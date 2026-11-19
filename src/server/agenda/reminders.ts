import { and, eq, gt, lte, sql } from "drizzle-orm";
import { getOrganizationServiceStatus } from "@/server/admin/clients";
import { conceptFromFicha } from "@/server/payments/auto-send-plan";
import { getDb, schema } from "@/lib/db";
import type { CalendarReminder } from "@/lib/db/schema";
import { dayLabelInTz, timeInTz } from "@/lib/time/slots";
import { SendError, sendText } from "@/server/inbox/send";
import { isWindowOpen } from "@/server/inbox/window";
import { sendTemplate, TemplateError } from "@/server/whatsapp/templates";
import {
  POST_SERVICE_DELAY_MINUTES,
  POST_SERVICE_SENT_MARK,
  POST_SERVICE_STALE_HOURS,
  postServiceDue,
  renderPostServiceMessage,
} from "@/lib/post-service";

/**
 * Recordatorios automáticos de cita (los que el dueño configure: uno o varios, a la hora que elija) — mismo
 * patrón in-process que `server/ai/followups.ts` (Constitución II: sin cola
 * externa). Con la ventana de 24h abierta manda texto libre; cerrada, manda
 * la plantilla configurada (si no hay una configurada para ese hueco, lo
 * salta — mandar fuera de ventana sin plantilla aprobada no es posible).
 */

/**
 * Un recordatorio cuyo momento ya pasó por más de esto se descarta sin
 * mandarlo: una cita agendada con 2 horas de aviso no debe recibir de golpe el
 * "3 días antes". Cubre un reinicio del servidor sin mandar avisos rancios.
 */
const STALE_AFTER_MS = 30 * 60 * 1000;

const SWEEP_INTERVAL_MS = 5 * 60 * 1000;

let sweeping = false;

export function startReminderSweeper(): void {
  setInterval(() => {
    if (sweeping) return; // el barrido anterior sigue corriendo — no se solapan
    sweeping = true;
    void runReminderSweep()
      .catch((err) => console.error("[recordatorios] barrido falló:", err))
      .finally(() => {
        sweeping = false;
      });
  }, SWEEP_INTERVAL_MS);
}

async function runReminderSweep(): Promise<void> {
  await runPostServiceSweep().catch((err) => console.error("[post-servicio] barrido falló:", err));
  const db = getDb();
  const orgs = await db
    .select({
      organizationId: schema.calendarSettings.organizationId,
      timezone: schema.calendarSettings.timezone,
      reminders: schema.calendarSettings.reminders,
    })
    .from(schema.calendarSettings)
    .where(eq(schema.calendarSettings.remindersEnabled, true));

  for (const org of orgs) {
    // Sin plan (o servicio suspendido): no se mandan recordatorios. Las citas
    // siguen en BD; al pagar, el barrido retoma los que aún estén por venir.
    const service = await getOrganizationServiceStatus(org.organizationId);
    if (!service || service.status === "suspended" || service.planLocked) continue;
    for (const reminder of org.reminders) {
      if (!(reminder.minutesBefore > 0)) continue;
      await sweepReminder(org.organizationId, org.timezone, reminder);
    }
  }
}

/**
 * «¿Cómo te fue?»: una vez por cita, unas horas después de que termina. Mensaje fijo del negocio (sin modelo, sin
 * tokens), solo con la ventana abierta (no hay plantilla para esto) y sin molestar a quien pidió que no le escriban.
 */
async function runPostServiceSweep(): Promise<void> {
  const db = getDb();
  const orgs = await db
    .select({
      organizationId: schema.calendarSettings.organizationId,
      message: schema.calendarSettings.postServiceMessage,
    })
    .from(schema.calendarSettings)
    .where(eq(schema.calendarSettings.postServiceEnabled, true));

  for (const org of orgs) {
    const service = await getOrganizationServiceStatus(org.organizationId);
    if (!service || service.status === "suspended" || service.planLocked) continue;

    const now = new Date();
    const rows = await db
      .select({
        bookingId: schema.booking.id,
        conversationId: schema.booking.conversationId,
        scheduledAt: schema.booking.scheduledAt,
        durationMinutes: schema.booking.durationMinutes,
        serviceName: schema.booking.serviceName,
        remindersSent: schema.booking.remindersSent,
        lastInboundAt: schema.conversation.lastInboundAt,
        followupsPausedAt: schema.conversation.followupsPausedAt,
        contactName: schema.contact.name,
      })
      .from(schema.booking)
      .innerJoin(schema.conversation, eq(schema.conversation.id, schema.booking.conversationId))
      .innerJoin(schema.contact, eq(schema.contact.id, schema.conversation.contactId))
      .where(
        and(
          eq(schema.booking.organizationId, org.organizationId),
          eq(schema.booking.kind, "session"),
          sql`${schema.booking.status} in ('agendada', 'realizada')`,
          eq(schema.booking.isTest, false),
          sql`${schema.contact.blockedAt} is null`,
          // Ya terminó (con el margen) y no hace más de un día: lo demás no se manda.
          sql`${schema.booking.scheduledAt} + (${schema.booking.durationMinutes} || ' minutes')::interval + (${POST_SERVICE_DELAY_MINUTES} || ' minutes')::interval <= now()`,
          sql`${schema.booking.scheduledAt} + (${schema.booking.durationMinutes} || ' minutes')::interval + (${POST_SERVICE_DELAY_MINUTES + POST_SERVICE_STALE_HOURS * 60} || ' minutes')::interval > now()`
        )
      );

    await runPostSaleSweep(org.organizationId, org.message, now);

    for (const row of rows) {
      if (!row.conversationId) continue;
      if (row.remindersSent.includes(POST_SERVICE_SENT_MARK)) continue;
      const endsAt = new Date(row.scheduledAt.getTime() + row.durationMinutes * 60_000);
      if (postServiceDue(endsAt, now) && !row.followupsPausedAt && isWindowOpen(row.lastInboundAt)) {
        const firstName = row.contactName?.trim().split(/\s+/)[0];
        const usable = firstName && !/^(contacto|cliente|usuario|sin nombre)/i.test(firstName) ? firstName : null;
        try {
          await sendText({
            conversationId: row.conversationId,
            organizationId: org.organizationId,
            text: renderPostServiceMessage(org.message, { nombre: usable, servicio: row.serviceName }),
            aiGenerated: false,
          });
        } catch (err) {
          if (!(err instanceof SendError)) throw err;
          console.error(`[post-servicio] no se pudo enviar a ${row.conversationId}: ${err.message}`);
        }
      }
      // Enviado, descartado por ventana cerrada o por baja: ya no se vuelve a intentar.
      await db
        .update(schema.booking)
        .set({ remindersSent: [...row.remindersSent, POST_SERVICE_SENT_MARK] })
        .where(eq(schema.booking.id, row.bookingId));
    }
  }
}

/**
 * «¿Cómo te fue?» tras una VENTA, para los negocios sin citas (tiendas, comercios…): cuando el trato
 * pasó a una etapa ganada hace unas horas. Una vez por conversación, con la misma plantilla y las mismas reglas
 * (ventana abierta, sin bloqueados ni bajas). Quien además tiene una cita reciente ya lo recibe por la cita.
 */
async function runPostSaleSweep(organizationId: string, message: string | null, now: Date): Promise<void> {
  const db = getDb();
  const rows = await db
    .select({
      conversationId: schema.conversation.id,
      lastInboundAt: schema.conversation.lastInboundAt,
      followupsPausedAt: schema.conversation.followupsPausedAt,
      contactName: schema.contact.name,
      ficha: schema.contact.ficha,
      occurredAt: schema.leadStageEvent.occurredAt,
    })
    .from(schema.leadStageEvent)
    .innerJoin(schema.contact, eq(schema.contact.id, schema.leadStageEvent.contactId))
    .innerJoin(
      schema.conversation,
      and(
        eq(schema.conversation.contactId, schema.contact.id),
        eq(schema.conversation.organizationId, organizationId),
        eq(schema.conversation.isTest, false)
      )
    )
    .where(
      and(
        eq(schema.leadStageEvent.organizationId, organizationId),
        eq(schema.leadStageEvent.toStageKind, "won"),
        eq(schema.leadStageEvent.approximate, false),
        sql`${schema.conversation.postSaleSentAt} is null`,
        sql`${schema.contact.blockedAt} is null`,
        sql`${schema.conversation.channel} <> 'email'`,
        // Entre 2 h y 26 h después de la venta: ni antes (puede no haber llegado) ni días después.
        sql`${schema.leadStageEvent.occurredAt} <= now() - (${POST_SERVICE_DELAY_MINUTES} || ' minutes')::interval`,
        sql`${schema.leadStageEvent.occurredAt} > now() - (${POST_SERVICE_DELAY_MINUTES + POST_SERVICE_STALE_HOURS * 60} || ' minutes')::interval`,
        // Con una cita reciente o próxima, el mensaje ya sale por la cita.
        sql`not exists (
          select 1 from booking b
          where b.contact_id = ${schema.contact.id}
            and b.kind = 'session'
            and b.status in ('agendada', 'realizada')
            and b.scheduled_at > now() - interval '3 days'
        )`
      )
    )
    .limit(100);

  const done = new Set<string>();
  for (const row of rows) {
    if (done.has(row.conversationId)) continue;
    done.add(row.conversationId);
    if (!row.followupsPausedAt && isWindowOpen(row.lastInboundAt)) {
      const firstName = row.contactName?.trim().split(/\s+/)[0];
      const usable = firstName && !/^(contacto|cliente|usuario|sin nombre)/i.test(firstName) ? firstName : null;
      const concept = conceptFromFicha((row.ficha as Record<string, unknown> | null) ?? null);
      try {
        await sendText({
          conversationId: row.conversationId,
          organizationId,
          text: renderPostServiceMessage(message, { nombre: usable, servicio: concept ?? "tu compra" }),
          aiGenerated: false,
        });
      } catch (err) {
        if (!(err instanceof SendError)) throw err;
        console.error(`[post-venta] no se pudo enviar a ${row.conversationId}: ${err.message}`);
      }
    }
    // Enviado o descartado (ventana cerrada, baja): no se vuelve a intentar.
    await db
      .update(schema.conversation)
      .set({ postSaleSentAt: now })
      .where(eq(schema.conversation.id, row.conversationId));
  }
}

async function sweepReminder(
  organizationId: string,
  timezone: string,
  reminder: CalendarReminder
): Promise<void> {
  const db = getDb();
  const now = new Date();
  const leadMs = reminder.minutesBefore * 60 * 1000;
  const cutoff = new Date(now.getTime() + leadMs);

  const rows = await db
    .select({
      bookingId: schema.booking.id,
      organizationId: schema.booking.organizationId,
      conversationId: schema.booking.conversationId,
      scheduledAt: schema.booking.scheduledAt,
      serviceName: schema.booking.serviceName,
      remindersSent: schema.booking.remindersSent,
      lastInboundAt: schema.conversation.lastInboundAt,
    })
    .from(schema.booking)
    .innerJoin(
      schema.conversation,
      eq(schema.conversation.id, schema.booking.conversationId)
    )
    .where(
      and(
        eq(schema.booking.organizationId, organizationId),
        eq(schema.booking.kind, "session"),
        eq(schema.booking.status, "agendada"),
        eq(schema.booking.isTest, false),
        // Contacto bloqueado en el CRM: no se le recuerda nada.
        sql`not exists (select 1 from contact c where c.id = ${schema.conversation.contactId} and c.blocked_at is not null)`,
        gt(schema.booking.scheduledAt, now),
        lte(schema.booking.scheduledAt, cutoff)
      )
    );

  for (const row of rows) {
    if (!row.conversationId) continue; // sin conversación no hay a quién mandarle
    if (row.remindersSent.includes(reminder.id)) continue;
    const dueAt = row.scheduledAt.getTime() - leadMs;
    const stale = now.getTime() - dueAt > STALE_AFTER_MS;
    if (!stale) {
      await attemptReminder(
        { ...row, timezone, message: reminder.message, templateId: reminder.templateId },
        reminder.id
      );
    }
    await getDb()
      .update(schema.booking)
      .set({ remindersSent: [...row.remindersSent, reminder.id] })
      .where(eq(schema.booking.id, row.bookingId));
  }
}

async function attemptReminder(
  row: {
    conversationId: string | null;
    organizationId: string;
    scheduledAt: Date;
    serviceName: string | null;
    timezone: string;
    message: string | null;
    templateId: string | null;
    lastInboundAt: Date | null;
  },
  reminderId: string
): Promise<void> {
  const conversationId = row.conversationId!;
  const windowOpen = isWindowOpen(row.lastInboundAt);
  const cuando = `${dayLabelInTz(row.scheduledAt.toISOString(), row.timezone)} a las ${timeInTz(row.scheduledAt.toISOString(), row.timezone)}`;

  try {
    if (windowOpen) {
      const template = row.message?.trim();
      if (!template) return; // sin texto configurado para este hueco: se salta
      const text = template
        .replaceAll("{{fecha}}", cuando)
        .replaceAll("{{servicio}}", row.serviceName ?? "tu cita");
      await sendText({ conversationId, organizationId: row.organizationId, text, aiGenerated: false });
      return;
    }

    if (!row.templateId) return; // ventana cerrada y sin plantilla: se salta
    await sendTemplate({
      organizationId: row.organizationId,
      conversationId,
      templateId: row.templateId,
      variables: [cuando],
    });
  } catch (err) {
    if (err instanceof SendError || err instanceof TemplateError) {
      console.error(
        `[recordatorios] no se pudo enviar (${reminderId}) a ${conversationId}: ${err.message}`
      );
      return;
    }
    throw err;
  }
}

