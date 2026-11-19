import { asc, count, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import {
  flowIssues,
  macroStepsError,
  parseConditions,
  parseSteps,
  parseTrigger,
  stepsLimitError,
  type FlowCondition,
  type FlowFrequency,
  type FlowInput,
  type FlowStep,
  type FlowTrigger,
  type MacroInput,
} from "@/lib/automation-flows";

/** Macros y flujos de una organización: lectura y escritura validadas. La ejecución vive en `engine.ts`. */

const MAX_MACROS = 50;
const MAX_FLOWS = 30;

type MacroDto = {
  id: string;
  name: string;
  steps: FlowStep[];
  issues: string[];
  updatedAt: string;
};

type FlowDto = {
  id: string;
  name: string;
  enabled: boolean;
  trigger: FlowTrigger;
  conditions: FlowCondition[];
  steps: FlowStep[];
  frequency: FlowFrequency;
  issues: string[];
  lastRunAt: string | null;
  runCount: number;
  updatedAt: string;
};

type RunDto = {
  id: string;
  kind: "flow" | "macro";
  flowId: string | null;
  name: string;
  event: string | null;
  contactName: string | null;
  status: "running" | "waiting" | "ok" | "failed" | "skipped";
  error: string | null;
  resumeAt: string | null;
  startedAt: string;
  finishedAt: string | null;
  log: unknown[];
};

function macroDto(r: typeof schema.automationMacro.$inferSelect): MacroDto {
  const steps = parseSteps(r.steps);
  return {
    id: r.id,
    name: r.name,
    steps,
    issues: flowIssues({ conditions: [], steps }),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function flowDto(r: typeof schema.automationFlow.$inferSelect): FlowDto {
  const steps = parseSteps(r.steps);
  const conditions = parseConditions(r.conditions);
  const trigger = parseTrigger(r.trigger) ?? { type: "message_received" as const };
  return {
    id: r.id,
    name: r.name,
    enabled: r.enabled,
    trigger,
    conditions,
    steps,
    frequency: r.frequency as FlowFrequency,
    issues: flowIssues({ trigger, conditions, steps }),
    lastRunAt: r.lastRunAt?.toISOString() ?? null,
    runCount: r.runCount,
    updatedAt: r.updatedAt.toISOString(),
  };
}

/* -------------------------------- macros ------------------------------- */

export async function listMacros(organizationId: string): Promise<MacroDto[]> {
  const rows = await getDb()
    .select()
    .from(schema.automationMacro)
    .where(eq(schema.automationMacro.organizationId, organizationId))
    .orderBy(asc(schema.automationMacro.position), asc(schema.automationMacro.createdAt));
  return rows.map(macroDto);
}

type WriteResult<T> = { ok: true; value: T } | { ok: false; status: 404 | 409 | 422; message: string };

export async function createMacro(organizationId: string, userId: string, input: MacroInput): Promise<WriteResult<MacroDto>> {
  const bad = macroStepsError(input.steps) ?? stepsLimitError(input.steps);
  if (bad) return { ok: false, status: 422, message: bad };
  const db = getDb();
  const n = (await db.select({ n: count() }).from(schema.automationMacro).where(eq(schema.automationMacro.organizationId, organizationId)))[0]?.n ?? 0;
  if (n >= MAX_MACROS) return { ok: false, status: 409, message: `Llegaste al límite de ${MAX_MACROS} macros.` };
  const [row] = await db
    .insert(schema.automationMacro)
    .values({
      id: newId("automationMacro"),
      organizationId,
      name: input.name,
      steps: input.steps,
      position: n,
      createdByUserId: userId,
    })
    .returning();
  return { ok: true, value: macroDto(row as typeof schema.automationMacro.$inferSelect) };
}

export async function updateMacro(
  organizationId: string,
  id: string,
  patch: Partial<MacroInput>
): Promise<WriteResult<MacroDto>> {
  if (patch.steps) {
    const bad = macroStepsError(patch.steps) ?? stepsLimitError(patch.steps);
    if (bad) return { ok: false, status: 422, message: bad };
  }
  const [row] = await getDb()
    .update(schema.automationMacro)
    .set({
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.steps !== undefined ? { steps: patch.steps } : {}),
      updatedAt: new Date(),
    })
    .where(scoped(schema.automationMacro.organizationId, organizationId, eq(schema.automationMacro.id, id)))
    .returning();
  if (!row) return { ok: false, status: 404, message: "Esa macro ya no existe." };
  return { ok: true, value: macroDto(row) };
}

export async function deleteMacro(organizationId: string, id: string): Promise<boolean> {
  const rows = await getDb()
    .delete(schema.automationMacro)
    .where(scoped(schema.automationMacro.organizationId, organizationId, eq(schema.automationMacro.id, id)))
    .returning({ id: schema.automationMacro.id });
  return rows.length > 0;
}

/* -------------------------------- flujos ------------------------------- */

export async function listFlows(organizationId: string): Promise<FlowDto[]> {
  const rows = await getDb()
    .select()
    .from(schema.automationFlow)
    .where(eq(schema.automationFlow.organizationId, organizationId))
    .orderBy(asc(schema.automationFlow.createdAt));
  return rows.map(flowDto);
}

export async function createFlow(organizationId: string, userId: string, input: FlowInput): Promise<WriteResult<FlowDto>> {
  const tooBig = stepsLimitError(input.steps);
  if (tooBig) return { ok: false, status: 422, message: tooBig };
  const db = getDb();
  const n = (await db.select({ n: count() }).from(schema.automationFlow).where(eq(schema.automationFlow.organizationId, organizationId)))[0]?.n ?? 0;
  if (n >= MAX_FLOWS) return { ok: false, status: 409, message: `Llegaste al límite de ${MAX_FLOWS} flujos.` };
  const [row] = await db
    .insert(schema.automationFlow)
    .values({
      id: newId("automationFlow"),
      organizationId,
      name: input.name,
      enabled: false,
      trigger: input.trigger,
      conditions: input.conditions,
      steps: input.steps,
      frequency: input.frequency,
      createdByUserId: userId,
    })
    .returning();
  return { ok: true, value: flowDto(row as typeof schema.automationFlow.$inferSelect) };
}

type FlowPatch = Partial<FlowInput> & { enabled?: boolean };

export async function updateFlow(organizationId: string, id: string, patch: FlowPatch): Promise<WriteResult<FlowDto>> {
  const tooBig = patch.steps ? stepsLimitError(patch.steps) : null;
  if (tooBig) return { ok: false, status: 422, message: tooBig };
  const db = getDb();
  const current = (
    await db
      .select()
      .from(schema.automationFlow)
      .where(scoped(schema.automationFlow.organizationId, organizationId, eq(schema.automationFlow.id, id)))
      .limit(1)
  )[0];
  if (!current) return { ok: false, status: 404, message: "Ese flujo ya no existe." };

  // Encender exige un flujo completo: un paso sin etiqueta o sin texto no puede correr.
  if (patch.enabled === true) {
    const trigger = patch.trigger ?? parseTrigger(current.trigger) ?? undefined;
    const issues = flowIssues({
      trigger,
      conditions: patch.conditions ?? parseConditions(current.conditions),
      steps: patch.steps ?? parseSteps(current.steps),
    });
    if (issues.length > 0) return { ok: false, status: 422, message: `Para encenderlo falta: ${issues.join(" ")}` };
  }

  const [row] = await db
    .update(schema.automationFlow)
    .set({
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.trigger !== undefined ? { trigger: patch.trigger } : {}),
      ...(patch.conditions !== undefined ? { conditions: patch.conditions } : {}),
      ...(patch.steps !== undefined ? { steps: patch.steps } : {}),
      ...(patch.frequency !== undefined ? { frequency: patch.frequency } : {}),
      ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
      updatedAt: new Date(),
    })
    .where(scoped(schema.automationFlow.organizationId, organizationId, eq(schema.automationFlow.id, id)))
    .returning();
  return { ok: true, value: flowDto(row as typeof schema.automationFlow.$inferSelect) };
}

export async function deleteFlow(organizationId: string, id: string): Promise<boolean> {
  const rows = await getDb()
    .delete(schema.automationFlow)
    .where(scoped(schema.automationFlow.organizationId, organizationId, eq(schema.automationFlow.id, id)))
    .returning({ id: schema.automationFlow.id });
  return rows.length > 0;
}

/* ------------------------------ historial ------------------------------ */

export async function listRuns(
  organizationId: string,
  opts: { flowId?: string; limit?: number } = {}
): Promise<RunDto[]> {
  const r = schema.automationRun;
  const rows = await getDb()
    .select({ run: r, contactName: schema.contact.name })
    .from(r)
    .leftJoin(schema.contact, eq(schema.contact.id, r.contactId))
    .where(scoped(r.organizationId, organizationId, opts.flowId ? eq(r.flowId, opts.flowId) : undefined))
    .orderBy(desc(r.startedAt))
    .limit(Math.min(opts.limit ?? 30, 100));
  return rows.map(({ run, contactName }) => ({
    id: run.id,
    kind: run.kind,
    flowId: run.flowId,
    name: run.name,
    event: run.event,
    contactName: contactName ?? null,
    status: run.status,
    error: run.error,
    resumeAt: run.resumeAt?.toISOString() ?? null,
    startedAt: run.startedAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
    log: Array.isArray(run.log) ? run.log : [],
  }));
}
