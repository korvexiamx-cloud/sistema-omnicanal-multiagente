import { AsyncLocalStorage } from "node:async_hooks";
import { and, count, desc, eq, max, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import {
  allConditionsHold,
  compileSteps,
  frequencyAllows,
  parseConditions,
  parseProgram,
  parseSteps,
  parseTrigger,
  shapeOf,
  STEP_LABEL,
  TRIGGER_EVENT,
  type Facts,
  type FlowFrequency,
  type FlowStep,
  type Instruction,
  type FlowTriggerType,
} from "@/lib/automation-flows";
import { executeStep, StepError, type StepContext } from "@/server/automations/steps";

/**
 * Motor de macros y flujos.
 *
 * - Flujo: `runFlowsForEvent` lo llama `dispatchEvent` (el mismo punto que alimenta el webhook de n8n) y el barrido
 *   (`sweeper.ts`) para «cliente sin contestar» y para retomar esperas. Cada corrida queda en `automation_run`.
 * - Macro: `runMacro` la lanza una persona desde la Bandeja, a su nombre.
 *
 * Seguridad contra bucles: lo que hace un flujo (mover de etapa, mandar un mensaje, etiquetar) emite eventos como
 * cualquier otro cambio. Mientras una corrida está en marcha, esos eventos NO arrancan flujos (siguen al webhook).
 * Y jamás corre en una conversación de prueba, con un contacto bloqueado o que pidió no recibir más mensajes.
 */

type RunScope = { runId: string };
const g = globalThis as typeof globalThis & { __crmFlowAls?: AsyncLocalStorage<RunScope> };
// En `globalThis` para que el aviso «ya hay una corrida» lo vean todos los paquetes del servidor, no una copia.
const als = (g.__crmFlowAls ??= new AsyncLocalStorage<RunScope>());

function insideFlowRun(): boolean {
  return als.getStore() !== undefined;
}

const MAX_RUN_MS = 5 * 60_000;

type LogEntry = { step: number; type: string; ok: boolean; note?: string; error?: string; at: string };

function errMessage(err: unknown): string {
  const m = err instanceof Error ? err.message : String(err);
  return m.slice(0, 300);
}

/* ------------------------------ contexto ------------------------------ */

type Resolved = {
  contactId: string;
  conversationId: string | null;
  isTest: boolean;
  blocked: boolean;
  optedOut: boolean;
  followupsPaused: boolean;
  channel: string;
};

/** Con una conversación o un contacto, completa el otro y lee las marcas que impiden escribirle. */
export async function resolveTarget(
  organizationId: string,
  ids: { contactId?: string | null; conversationId?: string | null }
): Promise<Resolved | null> {
  const db = getDb();
  const c = schema.conversation;
  let conv: typeof c.$inferSelect | undefined;
  if (ids.conversationId) {
    conv = (await db.select().from(c).where(scoped(c.organizationId, organizationId, eq(c.id, ids.conversationId))).limit(1))[0];
  } else if (ids.contactId) {
    conv = (
      await db
        .select()
        .from(c)
        .where(scoped(c.organizationId, organizationId, and(eq(c.contactId, ids.contactId), eq(c.isTest, false))))
        .limit(1)
    )[0];
  }
  const contactId = conv?.contactId ?? ids.contactId ?? null;
  if (!contactId) return null;
  const contact = (
    await db
      .select({ blockedAt: schema.contact.blockedAt, channel: schema.contact.channel })
      .from(schema.contact)
      .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)))
      .limit(1)
  )[0];
  if (!contact) return null;
  return {
    contactId,
    conversationId: conv?.id ?? null,
    isTest: conv?.isTest ?? false,
    blocked: contact.blockedAt !== null,
    optedOut: conv?.handoffReason === "baja",
    followupsPaused: conv?.followupsPausedAt != null,
    channel: conv?.channel ?? contact.channel,
  };
}

async function loadFacts(
  organizationId: string,
  target: { contactId: string; conversationId: string | null },
  opts: { text?: string; startedAt: Date }
): Promise<Facts> {
  const db = getDb();
  const conv = target.conversationId
    ? (
        await db
          .select()
          .from(schema.conversation)
          .where(scoped(schema.conversation.organizationId, organizationId, eq(schema.conversation.id, target.conversationId)))
          .limit(1)
      )[0]
    : undefined;

  let text = opts.text ?? "";
  let inboundCount = 0;
  if (conv) {
    const m = schema.message;
    const inbound = and(eq(m.conversationId, conv.id), eq(m.direction, "in"));
    inboundCount = (await db.select({ n: count() }).from(m).where(inbound))[0]?.n ?? 0;
    if (!text) {
      text = (await db.select({ text: m.text }).from(m).where(inbound).orderBy(desc(m.createdAt)).limit(1))[0]?.text ?? "";
    }
  }
  const stage = (
    await db
      .select({ stageId: schema.lead.stageId })
      .from(schema.lead)
      .where(scoped(schema.lead.organizationId, organizationId, eq(schema.lead.contactId, target.contactId)))
      .limit(1)
  )[0];
  const tags = await db
    .select({ tagId: schema.contactTag.tagId })
    .from(schema.contactTag)
    .where(eq(schema.contactTag.contactId, target.contactId));
  const tz = (
    await db
      .select({ timezone: schema.calendarSettings.timezone })
      .from(schema.calendarSettings)
      .where(eq(schema.calendarSettings.organizationId, organizationId))
      .limit(1)
  )[0]?.timezone;

  return {
    text,
    channel: conv?.channel ?? "whatsapp",
    inboundCount,
    stageId: stage?.stageId ?? null,
    tagIds: tags.map((t) => t.tagId),
    aiEnabled: conv ? conv.aiEnabled && !conv.handoffAt : false,
    assigned: Boolean(conv?.assignedUserId),
    repliedSinceStart: Boolean(conv?.lastInboundAt && conv.lastInboundAt.getTime() > opts.startedAt.getTime()),
    now: new Date(),
    timezone: tz ?? "America/Mexico_City",
  };
}

/* ------------------------------ corridas ------------------------------ */

type RunRow = typeof schema.automationRun.$inferSelect;

async function saveProgress(runId: string, patch: Partial<typeof schema.automationRun.$inferInsert>) {
  await getDb().update(schema.automationRun).set(patch).where(eq(schema.automationRun.id, runId));
}

/**
 * Ejecuta los pasos de una corrida desde `stepIndex`. Nunca lanza: todo desemboca en un estado guardado.
 * `waits` = false (macros): una espera se anota y se salta.
 */
async function executeRun(run: RunRow, opts: { waits: boolean }): Promise<RunRow["status"]> {
  const program = parseProgram(run.steps);
  const log: LogEntry[] = Array.isArray(run.log) ? (run.log as LogEntry[]) : [];
  const ctx: StepContext = {
    organizationId: run.organizationId,
    contactId: run.contactId,
    conversationId: run.conversationId,
    actorUserId: run.actorUserId,
  };
  const deadline = Date.now() + MAX_RUN_MS;
  const stamp = () => new Date().toISOString();

  const finish = async (status: RunRow["status"], error?: string) => {
    await saveProgress(run.id, { status, error: error ?? null, log, finishedAt: new Date(), resumeAt: null });
    return status;
  };

  try {
    let i = run.stepIndex;
    while (i < program.length) {
      const step = program[i] as Instruction;
      if (Date.now() > deadline) return await finish("failed", "La corrida tardó demasiado y se detuvo.");

      // Ramas («si… / si no…»): el programa aplanado salta al paso que toca.
      if (step.type === "goto") {
        i = step.to;
        continue;
      }
      if (step.type === "if") {
        const facts = await loadFacts(
          run.organizationId,
          { contactId: run.contactId ?? "", conversationId: run.conversationId },
          { startedAt: run.startedAt }
        );
        const holds = allConditionsHold(step.conditions, facts);
        log.push({
          step: i,
          type: "branch",
          ok: true,
          note: holds ? "Se cumple: sigue por «Sí»." : "No se cumple: sigue por «No».",
          at: stamp(),
        });
        i = holds ? i + 1 : step.elseTo;
        continue;
      }

      if (step.type === "wait") {
        if (!opts.waits) {
          log.push({ step: i, type: step.type, ok: true, note: "Las macros no esperan: paso omitido.", at: stamp() });
          i++;
          continue;
        }
        const resumeAt = new Date(Date.now() + step.minutes * 60_000);
        log.push({ step: i, type: step.type, ok: true, note: `Espera ${step.minutes} min`, at: stamp() });
        await saveProgress(run.id, { status: "waiting", stepIndex: i + 1, resumeAt, log });
        return "waiting";
      }

      if (step.type === "only_if") {
        const facts = await loadFacts(
          run.organizationId,
          { contactId: run.contactId ?? "", conversationId: run.conversationId },
          { startedAt: run.startedAt }
        );
        const holds = allConditionsHold(step.conditions, facts);
        log.push({
          step: i,
          type: step.type,
          ok: true,
          note: holds ? undefined : "No se cumplió la condición: aquí termina.",
          at: stamp(),
        });
        if (!holds) return await finish("skipped");
        i++;
        continue;
      }

      try {
        const out = await executeStep(step, ctx);
        log.push({ step: i, type: step.type, ok: true, note: out.note, at: stamp() });
        await saveProgress(run.id, { stepIndex: i + 1, log });
        i++;
      } catch (err) {
        const message = err instanceof StepError ? err.message : errMessage(err);
        log.push({ step: i, type: step.type, ok: false, error: message, at: stamp() });
        return await finish("failed", `${STEP_LABEL[step.type]}: ${message}`);
      }
    }
    return await finish("ok");
  } catch (err) {
    console.error("[flujos] la corrida falló:", err);
    log.push({ step: run.stepIndex, type: "run", ok: false, error: errMessage(err), at: stamp() });
    await finish("failed", errMessage(err)).catch(() => {});
    return "failed";
  }
}

/** Corre una corrida ya creada dentro del guardia anti-bucles. */
function runGuarded(run: RunRow, opts: { waits: boolean }): Promise<RunRow["status"]> {
  return als.run({ runId: run.id }, () => executeRun(run, opts));
}

async function createRun(input: {
  organizationId: string;
  kind: "flow" | "macro";
  flowId?: string;
  macroId?: string;
  name: string;
  event: string | null;
  contactId: string | null;
  conversationId: string | null;
  actorUserId?: string | null;
  steps: FlowStep[];
}): Promise<RunRow> {
  const rows = await getDb()
    .insert(schema.automationRun)
    .values({
      id: newId("automationRun"),
      organizationId: input.organizationId,
      kind: input.kind,
      flowId: input.flowId ?? null,
      macroId: input.macroId ?? null,
      name: input.name,
      event: input.event,
      contactId: input.contactId,
      conversationId: input.conversationId,
      actorUserId: input.actorUserId ?? null,
      status: "running",
      // El programa aplanado: una espera dentro de una rama se retoma con un simple número de paso.
      steps: compileSteps(input.steps),
      log: [],
    })
    .returning();
  return rows[0] as RunRow;
}

/* -------------------------------- flujos ------------------------------- */

type FlowRow = typeof schema.automationFlow.$inferSelect;

async function lastRunOf(organizationId: string, flowId: string, contactId: string): Promise<Date | null> {
  const r = (
    await getDb()
      .select({ at: max(schema.automationRun.startedAt) })
      .from(schema.automationRun)
      .where(
        and(
          eq(schema.automationRun.organizationId, organizationId),
          eq(schema.automationRun.flowId, flowId),
          eq(schema.automationRun.contactId, contactId)
        )
      )
  )[0];
  return r?.at ?? null;
}

/** Evalúa condiciones y frecuencia de UN flujo para UN contacto y, si toca, lo corre. Devuelve si arrancó. */
export async function tryStartFlow(
  flow: FlowRow,
  target: Resolved,
  opts: { event: string; text?: string }
): Promise<boolean> {
  if (target.isTest || target.blocked || target.optedOut) return false;
  const steps = parseSteps(flow.steps);
  if (steps.length === 0) return false;

  const last = await lastRunOf(flow.organizationId, flow.id, target.contactId);
  if (!frequencyAllows(flow.frequency as FlowFrequency, last, new Date())) return false;

  const startedAt = new Date();
  const facts = await loadFacts(flow.organizationId, target, { text: opts.text, startedAt });
  if (!allConditionsHold(parseConditions(flow.conditions), facts)) return false;

  const run = await createRun({
    organizationId: flow.organizationId,
    kind: "flow",
    flowId: flow.id,
    name: flow.name,
    event: opts.event,
    contactId: target.contactId,
    conversationId: target.conversationId,
    steps,
  });
  await getDb()
    .update(schema.automationFlow)
    .set({ lastRunAt: startedAt, runCount: sql`${schema.automationFlow.runCount} + 1` })
    .where(eq(schema.automationFlow.id, flow.id));
  await runGuarded(run, { waits: true });
  return true;
}

/**
 * Punto de entrada de los eventos. Mejor esfuerzo: jamás lanza (lo llama `dispatchEvent`, que lo suelta sin
 * esperar). Barato cuando el negocio no tiene flujos: una consulta indexada.
 */
export async function runFlowsForEvent(organizationId: string, event: string, data: unknown): Promise<void> {
  try {
    if (insideFlowRun()) return;
    const triggerTypes = (Object.keys(TRIGGER_EVENT) as FlowTriggerType[]).filter((t) => TRIGGER_EVENT[t] === event);
    if (triggerTypes.length === 0) return;

    const flows = await getDb()
      .select()
      .from(schema.automationFlow)
      .where(and(eq(schema.automationFlow.organizationId, organizationId), eq(schema.automationFlow.enabled, true)));
    const matching = flows.filter((f) => {
      const t = parseTrigger(f.trigger);
      return t !== null && triggerTypes.includes(t.type);
    });
    if (matching.length === 0) return;

    const shape = shapeOf(event, data);
    const target = await resolveTarget(organizationId, shape);
    if (!target) return;

    for (const flow of matching) {
      const trigger = parseTrigger(flow.trigger);
      if (!trigger) continue;
      if (trigger.type === "stage_changed" && trigger.stageId && trigger.stageId !== shape.toStageId) continue;
      try {
        await tryStartFlow(flow, target, { event, text: shape.text });
      } catch (err) {
        console.error(`[flujos] "${flow.name}" falló al arrancar:`, err);
      }
    }
  } catch (err) {
    console.warn("[flujos] no se pudo evaluar el evento", event, err);
  }
}

/** Retoma una corrida en espera cuyo momento ya llegó. Atómico: si otro proceso la tomó, no hace nada. */
export async function resumeRun(runId: string): Promise<boolean> {
  const claimed = (
    await getDb()
      .update(schema.automationRun)
      .set({ status: "running", resumeAt: null })
      .where(and(eq(schema.automationRun.id, runId), eq(schema.automationRun.status, "waiting")))
      .returning()
  )[0];
  if (!claimed) return false;

  // Si el flujo se apagó (o se borró) durante la espera, la corrida termina aquí.
  if (claimed.flowId) {
    const flow = (
      await getDb().select({ enabled: schema.automationFlow.enabled }).from(schema.automationFlow).where(eq(schema.automationFlow.id, claimed.flowId)).limit(1)
    )[0];
    if (!flow?.enabled) {
      await saveProgress(claimed.id, {
        status: "skipped",
        error: "El flujo se apagó mientras esperaba.",
        finishedAt: new Date(),
      });
      return true;
    }
  }
  if (claimed.contactId) {
    const target = await resolveTarget(claimed.organizationId, {
      contactId: claimed.contactId,
      conversationId: claimed.conversationId,
    });
    if (!target || target.blocked || target.optedOut) {
      await saveProgress(claimed.id, {
        status: "skipped",
        error: "El contacto ya no puede recibir mensajes.",
        finishedAt: new Date(),
      });
      return true;
    }
  }
  await runGuarded(claimed, { waits: true });
  return true;
}

/* -------------------------------- macros ------------------------------- */

type MacroRunResult =
  | { ok: true; runId: string; status: RunRow["status"]; error: string | null; log: LogEntry[] }
  | { ok: false; status: 404 | 409; message: string };

export async function runMacro(input: {
  organizationId: string;
  macroId: string;
  conversationId: string;
  userId: string;
}): Promise<MacroRunResult> {
  const db = getDb();
  const macro = (
    await db
      .select()
      .from(schema.automationMacro)
      .where(scoped(schema.automationMacro.organizationId, input.organizationId, eq(schema.automationMacro.id, input.macroId)))
      .limit(1)
  )[0];
  if (!macro) return { ok: false, status: 404, message: "Esa macro ya no existe." };
  const target = await resolveTarget(input.organizationId, { conversationId: input.conversationId });
  if (!target || !target.conversationId) return { ok: false, status: 404, message: "No se encontró la conversación." };
  const steps = parseSteps(macro.steps);
  if (steps.length === 0) return { ok: false, status: 409, message: "Esta macro todavía no tiene pasos." };

  const run = await createRun({
    organizationId: input.organizationId,
    kind: "macro",
    macroId: macro.id,
    name: macro.name,
    event: "manual",
    contactId: target.contactId,
    conversationId: target.conversationId,
    actorUserId: input.userId,
    steps,
  });
  const status = await runGuarded(run, { waits: false });
  const final = (await db.select().from(schema.automationRun).where(eq(schema.automationRun.id, run.id)).limit(1))[0] ?? run;
  return {
    ok: true,
    runId: run.id,
    status,
    error: final.error,
    log: Array.isArray(final.log) ? (final.log as LogEntry[]) : [],
  };
}
