import { and, desc, eq, gt, isNotNull, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { agentIdForChannelSql } from "@/server/agents/resolve";
import { z } from "zod";
import { chatJson } from "@/lib/ai";
import { getDb, schema } from "@/lib/db";
import { SendError, sendText } from "@/server/inbox/send";
import { MAX_INACTIVITY_MINUTES, MAX_RETARGETING_HOURS } from "@/lib/followup-limits";
import { findStaffProfessional } from "@/server/staff/identify";
import {
  buildContextualFollowup,
  fillFollowupVariables,
  isGenericFollowup,
  loadConversationMemory,
} from "@/server/ai/memory";

/**
* Retargeting y seguimiento por inactividad: mensajes automáticos cuando el
* cliente deja de responder tras la última respuesta del agente. In-process,
* sin cola externa — mismo patrón que el coalesce del turno del agente
* (Constitución II): un barrido periódico basta para el volumen de una
* instancia de un solo negocio o unos pocos clientes.
*
* Ambos mandan texto FIJO por defecto (no pasan por el LLM), así que funcionan
* aunque la organización no tenga proveedor de IA conectado. Solo si el negocio
* enciende «seguimientos con IA» (`agent_profile.followup_ai`) el modelo los
* reescribe; quién NO debe recibirlos lo decide el código (`detectFollowupPause`). En WhatsApp, si la
* ventana de 24h ya cerró, el envío falla con `window_closed` — se
* registra y no se reintenta (se cuenta como "intentado"), porque mandar
* fuera de ventana requeriría una plantilla aprobada, no texto libre.
*/

const SWEEP_INTERVAL_MS = 2 * 60 * 1000;

/**
 * Tope duro, para no caer en spam: UN mensaje de retargeting y UN recordatorio de inactividad por racha de silencio
 * (2 en total como máximo). Ya no es configurable: `agent_profile.inactivity_max_reminders` se ignora.
 */
export const MAX_RETARGETING_PER_STREAK = 1;
export const MAX_INACTIVITY_REMINDERS = 1;
const MAX_FOLLOWUPS_PER_STREAK = MAX_RETARGETING_PER_STREAK + MAX_INACTIVITY_REMINDERS;

let sweeping = false;
let started = false;

export function startFollowupSweeper(): void {
  // Una sola vez por proceso (igual que el barredor de silencios): un segundo arranque duplicaba los envíos.
  if (started) return;
  started = true;
  setInterval(() => {
    if (sweeping) return; // el barrido anterior sigue corriendo — no se solapan
              sweeping = true;
    void runFollowupSweep()
    .catch((err) => console.error("[followups] barrido falló:", err))
    .finally(() => {
      sweeping = false;
    });
  }, SWEEP_INTERVAL_MS);
}

async function runFollowupSweep(): Promise<void> {
  await sweepRetargeting();
  await sweepInactivity();
}

/**
* Candidatas: agente activo, sin atención humana (configurable), la última salida fue del negocio y
* nadie contestó desde entonces, y el lead sigue en una etapa ABIERTA del
* pipeline. Sin este último filtro, un cliente que ya cerró trato (won) o
* que se marcó como perdido (lost) seguía recibiendo empujones de
* retargeting/inactividad pensados para prospectos activos.
*/
function baseEligibility(
  stageIds: SQL
) {
  return and(
    eq(schema.conversation.isTest, false),
    // Contacto bloqueado en el CRM: ni retargeting ni recordatorios de inactividad.
    sql`not exists (select 1 from contact c where c.id = ${schema.conversation.contactId} and c.blocked_at is not null)`,
    // Correo: no hay ventana ni seguimiento — nunca se le insiste a nadie por esta vía.
    sql`not exists (select 1 from contact c where c.id = ${schema.conversation.contactId} and c.channel = 'email')`,
    // El cliente dijo "no" o "estoy evaluando": no se le insiste.
    isNull(schema.conversation.followupsPausedAt),
    // Quien solo abrió el chat (/start) y nunca escribió nada no es un prospecto al que insistirle: cada seguimiento
    // es un mensaje del plan. Un audio o una imagen sí cuentan como haber escrito.
    sql`exists (
      select 1 from message m
      where m.conversation_id = ${schema.conversation.id}
        and m.direction = 'in'
        and coalesce(m.text, '') !~* '^[[:space:]]*/start'
    )`,
    // Ya tiene una cita próxima: «¿Sigues ahí? te ayudo a agendar» no tiene sentido (y cuesta un mensaje).
    sql`not exists (
      select 1 from booking b
      where b.contact_id = ${schema.conversation.contactId}
        and b.kind = 'session'
        and b.status = 'agendada'
        and b.scheduled_at > now()
    )`,
    // Tope duro por racha: el retargeting cuenta como un intento más.
    sql`${schema.conversation.inactivityRemindersSent} + (case when ${schema.conversation.retargetingSentAt} is null then 0 else 1 end) < ${MAX_FOLLOWUPS_PER_STREAK}`,
    // Atención humana = handoff o IA apagada en la conversación: NUNCA se manda un seguimiento del bot mientras una
    // persona atiende (antes era una casilla por regla; ya no se puede dejar mandando).
    and(eq(schema.conversation.aiEnabled, true), isNull(schema.conversation.handoffAt)),
    // NULL = todas las etapas abiertas; si no, solo las elegidas.
    or(
      sql`${stageIds} is null`,
      sql`${stageIds} @> to_jsonb(${schema.pipelineStage.id}::text)`
    ),
    sql`${schema.conversation.lastOutboundAt} is not null`,
    or(
      isNull(schema.conversation.lastInboundAt),
      gt(schema.conversation.lastOutboundAt, schema.conversation.lastInboundAt)
      ),
    eq(schema.organization.status, "active"),
    // Sin plan: el agente está en pausa, tampoco manda seguimientos.
    or(
      isNotNull(schema.organization.planCatalogItemId),
      isNotNull(schema.organization.billingCycle),
      isNotNull(schema.organization.planAmountCents)
    ),
    eq(schema.agentProfile.enabled, true),
    // Canal con la IA apagada: tampoco manda seguimientos ahí.
    sql`not (${schema.agentProfile.aiDisabledChannels} @> to_jsonb(${schema.conversation.channel}::text))`,
    eq(schema.pipelineStage.kind, "open")
    );
}

async function sweepRetargeting(): Promise<void> {
  const db = getDb();
  const rows = await db
  .select({
    conversationId: schema.conversation.id,
    organizationId: schema.conversation.organizationId,
    // Ya no hay mensaje propio por etapa: se usa siempre el general de Automatización.
    message: sql<string | null>`null`,
    fallbackMessage: schema.agentProfile.retargetingMessage,
    ai: schema.agentProfile.retargetingAi,
  })
  .from(schema.conversation)
  .innerJoin(
    schema.agentProfile,
    eq(
      schema.agentProfile.id,
      agentIdForChannelSql(schema.conversation.organizationId, schema.conversation.channel)
    )
    )
  .innerJoin(
    schema.organization,
    eq(schema.organization.id, schema.conversation.organizationId)
    )
  .innerJoin(schema.lead, eq(schema.lead.contactId, schema.conversation.contactId))
      .innerJoin(schema.pipelineStage, eq(schema.pipelineStage.id, schema.lead.stageId))
  .where(
    and(
      baseEligibility(
        sql`${schema.agentProfile.retargetingStageIds}`
      ),
      eq(schema.agentProfile.retargetingEnabled, true),
      isNull(schema.conversation.retargetingSentAt),
      sql`${schema.conversation.lastOutboundAt} <= now() - (least(${schema.agentProfile.retargetingDelayHours}, ${MAX_RETARGETING_HOURS}) || ' hours')::interval`
      )
    );

for (const row of rows) {
  const message = row.message?.trim() || row.fallbackMessage?.trim();
  if (!message) continue;
  // Se RESERVA el envío antes de mandarlo (condicional): si algo truena a medias o corre otro barrido, no se
  // duplica; y un error inesperado en UNA conversación no aborta las demás.
  const claimed = await getDb()
    .update(schema.conversation)
    .set({ retargetingSentAt: new Date() })
    .where(and(eq(schema.conversation.id, row.conversationId), isNull(schema.conversation.retargetingSentAt)))
    .returning({ id: schema.conversation.id });
  if (claimed.length === 0) continue;
  try {
    await attemptFollowup(row.conversationId, row.organizationId, message, row.ai);
  } catch (err) {
    console.error(`[followups] retargeting de ${row.conversationId} falló:`, err);
  }
}
}

async function sweepInactivity(): Promise<void> {
  const db = getDb();
  const rows = await db
  .select({
    conversationId: schema.conversation.id,
    organizationId: schema.conversation.organizationId,
    message: sql<string | null>`null`,
    fallbackMessage: schema.agentProfile.inactivityMessage,
    ai: schema.agentProfile.inactivityAi,
    remindersSent: schema.conversation.inactivityRemindersSent,
  })
  .from(schema.conversation)
  .innerJoin(
    schema.agentProfile,
    eq(
      schema.agentProfile.id,
      agentIdForChannelSql(schema.conversation.organizationId, schema.conversation.channel)
    )
    )
  .innerJoin(
    schema.organization,
    eq(schema.organization.id, schema.conversation.organizationId)
    )
  .innerJoin(schema.lead, eq(schema.lead.contactId, schema.conversation.contactId))
  .innerJoin(schema.pipelineStage, eq(schema.pipelineStage.id, schema.lead.stageId))
  .where(
    and(
      baseEligibility(
        sql`${schema.agentProfile.inactivityStageIds}`
      ),
      eq(schema.agentProfile.inactivityEnabled, true),
      lt(schema.conversation.inactivityRemindersSent, MAX_INACTIVITY_REMINDERS),
      // El recordatorio N dispara a N * delay minutos desde la última
      // salida — así la racha se espacía en vez de mandarlos todos juntos.
      sql`${schema.conversation.lastOutboundAt} <= now() - ((least(${schema.agentProfile.inactivityDelayMinutes}, ${MAX_INACTIVITY_MINUTES}) * (${schema.conversation.inactivityRemindersSent} + 1)) || ' minutes')::interval`
      )
    );

for (const row of rows) {
  const message = row.message?.trim() || row.fallbackMessage?.trim();
  if (!message) continue;
  const claimed = await getDb()
    .update(schema.conversation)
    .set({ inactivityRemindersSent: row.remindersSent + 1 })
    .where(
      and(
        eq(schema.conversation.id, row.conversationId),
        eq(schema.conversation.inactivityRemindersSent, row.remindersSent)
      )
    )
    .returning({ id: schema.conversation.id });
  if (claimed.length === 0) continue;
  try {
    await attemptFollowup(row.conversationId, row.organizationId, message, row.ai);
  } catch (err) {
    console.error(`[followups] recordatorio de ${row.conversationId} falló:`, err);
  }
}
}

async function attemptFollowup(
  conversationId: string,
  organizationId: string,
  fixedText: string,
  /** El negocio encendió la reescritura con IA; apagado = el texto fijo tal cual. */
  ai: boolean
  ): Promise<void> {
  // Un miembro del equipo (modo staff) no es un prospecto: ni retargeting ni
  // recordatorios de inactividad. El barrido igual lo cuenta como "intentado".
  const contact = await getDb()
    .select({
      contactId: schema.contact.id,
      channel: schema.contact.channel,
      waIdentity: schema.contact.waIdentity,
      phone: schema.contact.phone,
    })
    .from(schema.conversation)
    .innerJoin(schema.contact, eq(schema.contact.id, schema.conversation.contactId))
    .where(eq(schema.conversation.id, conversationId))
    .limit(1)
    .then((r) => r[0]);
  if (contact && (await findStaffProfessional(organizationId, contact))) return;
  // Memoria de la conversación: de qué hablaban, qué se le mostró, qué quedó sin contestar. Un fallo aquí no frena
  // el seguimiento (sale el texto fijo, como siempre).
  const memory = contact
    ? await loadConversationMemory({ organizationId, conversationId, contactId: contact.contactId, windowSize: 12 }).catch(
        () => null
      )
    : null;
  const personalized = ai ? await personalizeFollowup(conversationId, organizationId, fixedText, memory?.text ?? null) : null;
  if (personalized === "skip") return;
  // Sin IA (cero tokens): si el texto del negocio es el genérico («¿Sigues ahí?…») se manda uno con CONTEXTO armado por
  // código (horarios sin elegir, lo que se le mostró, la pregunta pendiente, el tema). Un texto escrito a propósito
  // (promoción, aviso) se respeta, y si trae {tema}/{nombre} se llenan con lo que de verdad se habló.
  const hasVariables = /\{(tema|nombre)\}/i.test(fixedText);
  const contextual =
    memory && !hasVariables && isGenericFollowup(fixedText)
      ? buildContextualFollowup({
          firstName: memory.firstName,
          shown: memory.shown,
          pendingSlots: memory.pendingSlots,
          pendingQuestion: memory.pendingQuestion,
          topic: memory.topic,
        })
      : null;
  const text =
    personalized ??
    contextual ??
    fillFollowupVariables(fixedText, { topic: memory?.topic ?? null, firstName: memory?.firstName ?? null });
  try {
    await sendText({ conversationId, organizationId, text, aiGenerated: personalized !== null });
  } catch (err) {
    if (err instanceof SendError) {
      console.error(
        `[followups] no se pudo enviar a ${conversationId}: ${err.code} — ${err.message}`
        );
      return;
    }
    throw err;
  }
}

const followupTextSchema = z.object({
  text: z.string().min(1),
  /** El modelo avisa si el cliente ya dijo que no / que está evaluando. */
  skip: z.boolean().optional(),
});

/**
 * Reescribe el seguimiento con memoria de la conversación: distinto cada vez,
 * sin repetir lo ya dicho y sin empujar al pago si el cliente no lo pidió.
 * null → se manda el texto fijo (sin IA o si algo falla: un hipo del
 * proveedor nunca deja al cliente sin seguimiento ni tumba el barrido).
 * "skip" → el modelo vio que el cliente ya dijo no/evaluando: se pausa.
 */
async function personalizeFollowup(
  conversationId: string,
  organizationId: string,
  fixedText: string,
  /** La memoria de la conversación (Ficha, lo mostrado, la pregunta pendiente…). */
  memoryText: string | null = null
): Promise<string | "skip" | null> {
  try {
    const recent = await getDb()
      .select({ direction: schema.message.direction, text: schema.message.text })
      .from(schema.message)
      .where(
        and(
          eq(schema.message.conversationId, conversationId),
          isNotNull(schema.message.text)
        )
      )
      .orderBy(desc(schema.message.createdAt))
      .limit(12);
    if (recent.length === 0) return null;
    const history = recent
      .reverse()
      .map((m) => `${m.direction === "in" ? "CLIENTE" : "NEGOCIO"}: ${(m.text ?? "").slice(0, 400)}`)
      .join("\n");
    const result = await chatJson(
      followupTextSchema,
      [
        {
          role: "system",
          content: [
            "Escribes UN mensaje corto de seguimiento (máx. 2 frases, tono cálido y natural, 1 emoji como mucho) para un cliente que dejó de contestar.",
            `Es el ÚNICO seguimiento que se le manda al cliente en esta racha de silencio (nunca habrá otro): hazlo valer, aporta algo nuevo (un ejemplo, una pregunta concreta) y NO repitas lo ya dicho en la conversación.`,
            "Retoma lo último de lo que hablaron y menciona algo CONCRETO de esta conversación (el servicio, el artículo, el dato o la pregunta que quedó sin contestar), nunca un «¿sigues ahí?» genérico. No presiones para pagar si el cliente no pidió pagar. No inventes precios ni datos.",
            ...(memoryText ? [memoryText] : []),
            `Mensaje base del negocio (solo como guía de intención): ${fixedText}`,
            'Si en la conversación el cliente ya dijo que no quiere, que lo está evaluando o que no le escriban, responde {"text":"-","skip":true}.',
            'Responde ÚNICAMENTE JSON: {"text":"...","skip":false}.',
          ].join("\n"),
        },
        { role: "user", content: history },
      ],
      // judge: true usa el modelo barato (AI_JUDGE_MODEL) — un seguimiento de 2
      // frases no necesita el modelo grande.
      { organizationId, timeoutMs: 20_000, judge: true }
    );
    if (!result.ok) return null;
    if (result.data.skip) {
      await getDb()
        .update(schema.conversation)
        .set({ followupsPausedAt: new Date() })
        .where(eq(schema.conversation.id, conversationId));
      return "skip";
    }
    return result.data.text.trim() || null;
  } catch (err) {
    console.error(`[followups] personalización falló: ${err}`);
    return null;
  }
}
