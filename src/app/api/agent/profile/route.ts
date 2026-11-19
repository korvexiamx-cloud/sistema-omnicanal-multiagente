import { eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { agentCondition, getPrimaryAgent } from "@/server/agents/resolve";
import { selectedAgent } from "@/server/agents/selected";
import { isAiConfiguredForOrg } from "@/lib/ai";
import { RAW_PROMPT_MAX_LENGTH } from "@/lib/agent-limits";
import { CHANNEL_ORDER } from "@/lib/channels";
import { parseStaffConfig, staffConfigSchema } from "@/lib/staff-config";
import { clientConfigSchema, parseClientConfig } from "@/lib/client-config";
import { notifyConfigSchema, parseNotifyConfig } from "@/lib/notify-config";
import { handoffRulesSchema, parseHandoffRules } from "@/lib/handoff-rules";
import { MAX_INACTIVITY_MINUTES, MAX_RETARGETING_HOURS } from "@/lib/followup-limits";
import {
  customMessagesSchema,
  fixedAttachmentsSchema,
  fixedMessagesSchema,
  parseCustomMessages,
  parseFixedAttachments,
  parseFixedMessages,
  validateRecognizable,
} from "@/lib/fixed-messages";

import { getOrgEnabledChannels } from "@/server/channels/enabled";

export const dynamic = "force-dynamic";

/**
 * Con varios agentes, esta ruta lee y escribe el agente que se está editando (el elegido en Agente de IA; sin elección, el
 * principal). Lo que es del NEGOCIO entero —modo staff y avisos al equipo— vive siempre en el principal.
 */
export const GET = withAuth(async (session) => {
  const p = await selectedAgent(session.organizationId);
  if (!p) return apiError(404, "not_found", "Perfil del agente no encontrado");
  const primary = p.isPrimary ? p : ((await getPrimaryAgent(session.organizationId)) ?? p);
  const channels = await getOrgEnabledChannels(session.organizationId);
  return Response.json({
    agent: { id: p.id, isPrimary: p.isPrimary },
    profile: {
      enabled: p.enabled,
      name: p.name,
      tone: p.tone,
      instructions: p.instructions,
      escalationRules: p.escalationRules,
      greeting: p.greeting,
      persona: p.persona,
      objective: p.objective,
      keyInfo: p.keyInfo,
      doNot: p.doNot,
      promptMode: p.promptMode,
      rawPrompt: p.rawPrompt,
      responseLength: p.responseLength,
      useEmojis: p.useEmojis,
      retargetingEnabled: p.retargetingEnabled,
      retargetingDelayHours: p.retargetingDelayHours,
      retargetingMessage: p.retargetingMessage,
      retargetingSkipHandoff: p.retargetingSkipHandoff,
      retargetingStageIds: p.retargetingStageIds,
      inactivityEnabled: p.inactivityEnabled,
      inactivityDelayMinutes: p.inactivityDelayMinutes,
      inactivityMessage: p.inactivityMessage,
      inactivityMaxReminders: p.inactivityMaxReminders,
      inactivitySkipHandoff: p.inactivitySkipHandoff,
      inactivityStageIds: p.inactivityStageIds,
      avoidRepeats: p.avoidRepeats,
      neverSilent: p.neverSilent,
      aiDisabledChannels: p.aiDisabledChannels,
      agentMode: p.agentMode,
      staffConfig: parseStaffConfig(primary.staffConfig),
      // Modo clientes: es POR AGENTE (el que se está editando), no del principal.
      clientConfig: parseClientConfig(p.clientConfig),
      notifyConfig: parseNotifyConfig(primary.notifyConfig),
      fixedMessages: parseFixedMessages(p.fixedMessages),
      fixedAttachments: parseFixedAttachments(p.fixedAttachments),
      hiddenFixed: Array.isArray(p.hiddenFixed) ? p.hiddenFixed.filter((x): x is string => typeof x === "string") : [],
      customMessages: parseCustomMessages(p.customMessages),
      handoffRules: parseHandoffRules(p.handoffRules),
      handoffOnPaymentLink: p.handoffOnPaymentLink,
      paymentLinksEnabled: p.paymentLinksEnabled,
      handoffOnPaymentPaid: p.handoffOnPaymentPaid,
      followupAi: p.followupAi,
      retargetingAi: p.retargetingAi,
      inactivityAi: p.inactivityAi,
    },
    aiConfigured: await isAiConfiguredForOrg(session.organizationId),
    // Negocios de autoservicio: de ellos depende quién paga la IA (`null` = negocio de siempre: el aviso de siempre).
    // Solo los canales que el administrador le dejó a este negocio.
    availableChannels: CHANNEL_ORDER.filter((c) => channels.has(c)),
  });
});

const putSchema = z.object({
  enabled: z.boolean().optional(),
  name: z.string().trim().min(1).max(60).optional(),
  tone: z.string().max(2000).nullable().optional(),
  instructions: z.string().max(8000).nullable().optional(),
  escalationRules: z.string().max(4000).nullable().optional(),
  greeting: z.string().max(1000).nullable().optional(),
  persona: z.string().max(6000).nullable().optional(),
  objective: z.string().max(3000).nullable().optional(),
  keyInfo: z.string().max(8000).nullable().optional(),
  doNot: z.string().max(4000).nullable().optional(),
  promptMode: z.enum(["structured", "raw"]).optional(),
  rawPrompt: z.string().max(RAW_PROMPT_MAX_LENGTH).nullable().optional(),
  responseLength: z.enum(["breve", "normal", "detallado"]).optional(),
  useEmojis: z.boolean().optional(),
  retargetingEnabled: z.boolean().optional(),
  retargetingDelayHours: z.number().int().min(1).max(MAX_RETARGETING_HOURS).optional(),
  retargetingMessage: z.string().max(1000).nullable().optional(),
  retargetingSkipHandoff: z.boolean().optional(),
  retargetingStageIds: z.array(z.string().max(100)).max(100).nullable().optional(),
  inactivityEnabled: z.boolean().optional(),
  inactivityDelayMinutes: z.number().int().min(1).max(MAX_INACTIVITY_MINUTES).optional(),
  inactivityMessage: z.string().max(1000).nullable().optional(),
  inactivityMaxReminders: z.number().int().min(1).max(10).optional(),
  inactivitySkipHandoff: z.boolean().optional(),
  inactivityStageIds: z.array(z.string().max(100)).max(100).nullable().optional(),
  avoidRepeats: z.boolean().optional(),
  neverSilent: z.boolean().optional(),
  // Canales donde la IA NO responde (solo canales que existen; sin repetidos).
  aiDisabledChannels: z.array(z.enum(CHANNEL_ORDER as [string, ...string[]])).max(10).optional(),
  agentMode: z.enum(["legacy", "agent"]).optional(),
  // Modo staff por casillas (qué se puede consultar y cómo se contesta).
  staffConfig: staffConfigSchema.optional(),
  // Modo clientes por agente (qué se le da a un cliente y cómo se le reconoce).
  clientConfig: clientConfigSchema.optional(),
  // A quién avisa por Telegram cada evento.
  notifyConfig: notifyConfigSchema.optional(),
  handoffOnPaymentLink: z.boolean().optional(),
  paymentLinksEnabled: z.boolean().optional(),
  handoffOnPaymentPaid: z.boolean().optional(),
  followupAi: z.boolean().optional(),
  retargetingAi: z.boolean().optional(),
  inactivityAi: z.boolean().optional(),
  // Mensajes fijos propios (título + texto).
  customMessages: customMessagesSchema.optional(),
  // Reglas de traspaso a una persona (frases del cliente que lo pasan a alguien del equipo).
  handoffRules: handoffRulesSchema.optional(),
  // Textos fijos editables (despedida, cancelar, reagendar). Los que el flujo reconoce por cómo empiezan deben ser reconocibles.
  fixedMessages: fixedMessagesSchema
    .refine(
      (m) => Object.entries(m).every(([id, v]) => validateRecognizable(id as keyof typeof m, v ?? "") === null),
      { message: "Un mensaje debe empezar con una frase de al menos 12 letras antes de cualquier {variable}." }
    )
    .optional(),
  // Adjuntos de los textos fijos del sistema (por id). Se guardan completos: lo que no viene, se quita.
  fixedAttachments: fixedAttachmentsSchema.optional(),
  // Mensajes fijos de fábrica quitados de la lista (el código no los manda).
  hiddenFixed: z.array(z.enum(["farewell", "payment_link_intro"])).max(10).optional(),
});

export const PUT = withCapability("agent_catalog", async (session, req: Request) => {
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;

  const db = getDb();
  const target = await selectedAgent(session.organizationId);
  if (!target) return apiError(404, "not_found", "Perfil no encontrado");
  // Modo staff y avisos al equipo son del negocio entero: siempre van al agente principal.
  const { staffConfig, notifyConfig, ...own } = body.data;
  if (staffConfig !== undefined || notifyConfig !== undefined) {
    const shared: Partial<typeof schema.agentProfile.$inferInsert> = { updatedAt: new Date() };
    if (staffConfig !== undefined) shared.staffConfig = staffConfig;
    if (notifyConfig !== undefined) shared.notifyConfig = notifyConfig;
    await db.update(schema.agentProfile).set(shared).where(agentCondition(session.organizationId));
  }
  if (Object.keys(own).length > 0 || (staffConfig === undefined && notifyConfig === undefined)) {
    const updated = await db
      .update(schema.agentProfile)
      .set({ ...own, updatedAt: new Date() })
      .where(scoped(schema.agentProfile.organizationId, session.organizationId, eq(schema.agentProfile.id, target.id)))
      .returning({ id: schema.agentProfile.id });
    if (!updated[0]) return apiError(404, "not_found", "Perfil no encontrado");
  }
  return Response.json({ ok: true });
});
