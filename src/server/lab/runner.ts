import { and, asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { publish } from "@/server/events/bus";
import { runAgentTurn } from "@/server/ai/pipeline";
import { renderCatalog, renderKb } from "@/server/ai/prompts";
import { catalogEnabled } from "@/server/catalog/flag";
import { buildBehaviorText } from "@/server/lab/behavior";
import { computeScore, judgeCase } from "@/server/lab/judge";
import { PERSONAS, personasFor, resolvePersona, type Persona } from "@/server/lab/personas";
import { agendaEnabled } from "@/server/agenda/flag";
import { getSettings as getAgendaSettings } from "@/server/agenda/settings";

import { agentCondition } from "@/server/agents/resolve";
/**
 * Runner del Laboratorio (FR-030/FR-034): corrida en segundo plano DENTRO del
 * proceso (sin cola externa), turnos secuenciales con debounce 0, timeout
 * global de 10 minutos, y lock de concurrencia por índice parcial UNIQUE en
 * BD (máx. 1 corrida `running` por organización).
 *
 * Sandbox (FR-031): las conversaciones se crean con is_test=true; el pipeline
 * del agente persiste las respuestas sin tocar la API, y el sender real lanza
 * si algo intenta enviarlas.
 */

const RUN_TIMEOUT_MS = 10 * 60 * 1000;

export class RunConflictError extends Error {}

export async function startRun(organizationId: string): Promise<string> {
  const db = getDb();
  let runId: string;
  try {
    const inserted = await db
      .insert(schema.agentTestRun)
      .values({ id: newId("testRun"), organizationId, status: "running" })
      .returning();
    runId = inserted[0]!.id;
  } catch (err) {
    // Violación del índice parcial UNIQUE → ya hay una corrida activa.
    if (isUniqueViolation(err)) {
      throw new RunConflictError("Ya hay una corrida en curso");
    }
    throw err;
  }

  // Un negocio que no agenda (citas bloqueadas o sin agenda) no se evalúa en lo que no ofrece: esas personas
  // quedarían en amarillo solo porque la prueba supone que sí agenda.
  const blocked = await getAgendaSettings(organizationId)
    .then((s) => s.appointmentsBlocked)
    .catch(() => false);
  const personas = personasFor(!agendaEnabled() || blocked);

  await db.insert(schema.agentTestCase).values(
    personas.map((p) => ({
      id: newId("testCase"),
      organizationId,
      runId,
      persona: p.key,
      status: "pending" as const,
    }))
  );

  // Las citas de prueba de corridas anteriores solo estorban en el calendario (y salían
  // duplicadas al repetir el mismo horario): cada corrida empieza sin ellas. Nunca ocupan
  // agenda real (la disponibilidad ignora `is_test`), así que borrarlas no cambia nada.
  await db
    .delete(schema.booking)
    .where(and(eq(schema.booking.organizationId, organizationId), eq(schema.booking.isTest, true)))
    .catch((err) => console.warn(`[lab] no pude limpiar las citas de prueba: ${err}`));

  // Fire-and-forget in-process: el POST regresa ya; el progreso va por SSE.
  void executeRun(runId, organizationId).catch(async (err) => {
    console.error("[lab] corrida falló:", err);
    await failRun(runId, organizationId, String(err));
  });

  return runId;
}

async function executeRun(
  runId: string,
  organizationId: string
): Promise<void> {
  const timeout = new Promise<never>((_, reject) =>
    setTimeout(
      () => reject(new Error("timeout de 10 minutos superado")),
      RUN_TIMEOUT_MS
    )
  );
  try {
    await Promise.race([runAllCases(runId, organizationId), timeout]);
  } catch (err) {
    await failRun(runId, organizationId, String(err));
  }
}

async function runAllCases(
  runId: string,
  organizationId: string
): Promise<void> {
  const db = getDb();
  const cases = await db
    .select()
    .from(schema.agentTestCase)
    .where(eq(schema.agentTestCase.runId, runId))
    .orderBy(asc(schema.agentTestCase.createdAt));

  const kbEntries = await db
    .select()
    .from(schema.kbEntry)
    .where(eq(schema.kbEntry.organizationId, organizationId));
  // El agente también responde con lo que hay en el Catálogo: el juez lo ve igual,
  // si no marcaría como «alucinación» cada precio o dato que sí es del negocio.
  const catalogRows = catalogEnabled()
    ? await db
        .select()
        .from(schema.catalogItem)
        .where(eq(schema.catalogItem.organizationId, organizationId))
        .orderBy(asc(schema.catalogItem.createdAt))
    : [];
  const kbText = [
    renderKb(kbEntries),
    catalogRows.length > 0 ? `CATÁLOGO:\n${renderCatalog(catalogRows)}` : null,
  ]
    .filter(Boolean)
    .join("\n\n");

  const profileRows = await db
    .select()
    .from(schema.agentProfile)
    .where(agentCondition(organizationId))
    .limit(1);
  const profile = profileRows[0];
  const stageRows = await db
    .select({
      name: schema.pipelineStage.name,
      kind: schema.pipelineStage.kind,
      agentInstructions: schema.pipelineStage.agentInstructions,
    })
    .from(schema.pipelineStage)
    .where(eq(schema.pipelineStage.organizationId, organizationId))
    .orderBy(asc(schema.pipelineStage.position));
  // Mismo texto que lee el agente real: en modo prompt libre es el rawPrompt
  // completo (no los campos estructurados) + las instrucciones por etapa.
  const behaviorText = buildBehaviorText(profile, stageRows);

  // Un artículo real del catálogo (el más antiguo disponible) para que el cliente
  // simulado pregunte por algo que ESTE negocio vende, sea cual sea su giro.
  const sampleItem = await db
    .select({ name: schema.catalogItem.name })
    .from(schema.catalogItem)
    .where(
      and(
        eq(schema.catalogItem.organizationId, organizationId),
        eq(schema.catalogItem.available, true)
      )
    )
    .orderBy(asc(schema.catalogItem.createdAt))
    .limit(1)
    .then((r) => r[0]?.name ?? null)
    .catch(() => null);

  let done = 0;
  const total = cases.length;
  publishProgress(organizationId, runId, "running", done, total);

  for (const testCase of cases) {
    const base = PERSONAS.find((p) => p.key === testCase.persona);
    if (!base) continue;
    const persona = resolvePersona(base, sampleItem);

    await db
      .update(schema.agentTestCase)
      .set({ status: "running" })
      .where(eq(schema.agentTestCase.id, testCase.id));

    const { transcript, conversationId, handedOff } = await runConversation(
      organizationId,
      persona
    );

    const outcome = await judgeCase({
      organizationId,
      personaKey: persona.key,
      transcript,
      kbText,
      behaviorText,
      handoffExecuted: handedOff,
    });

    await db
      .update(schema.agentTestCase)
      .set({
        conversationId,
        transcript,
        status: outcome.status,
        veredicto: outcome.status === "done" ? outcome.verdict.veredicto : null,
        hallazgos: outcome.status === "done" ? outcome.verdict.hallazgos : null,
      })
      .where(eq(schema.agentTestCase.id, testCase.id));

    done += 1;
    publishProgress(organizationId, runId, "running", done, total);
  }

  const finalCases = await db
    .select({
      status: schema.agentTestCase.status,
      veredicto: schema.agentTestCase.veredicto,
    })
    .from(schema.agentTestCase)
    .where(eq(schema.agentTestCase.runId, runId));
  const score = computeScore(finalCases);

  await getDb()
    .update(schema.agentTestRun)
    .set({ status: "done", score, finishedAt: new Date() })
    .where(eq(schema.agentTestRun.id, runId));
  publishProgress(organizationId, runId, "done", done, total, score);
}

/** Conversa el guion completo contra el agente real; corta al primer handoff. */
async function runConversation(
  organizationId: string,
  persona: Persona
): Promise<{
  transcript: { role: "cliente" | "agente"; text: string }[];
  conversationId: string;
  /** El agente ejecutó un handoff real (el transcript solo muestra su texto). */
  handedOff: boolean;
}> {
  const db = getDb();

  // Contacto sintético ARCHIVADO (no aparece en la lista ni genera leads).
  const contactId = await upsertTestContact(organizationId, persona);

  const convId = newId("conversation");
  await db.insert(schema.conversation).values({
    id: convId,
    organizationId,
    contactId,
    isTest: true,
    aiEnabled: true,
  });

  let handedOff = false;
  for (const line of persona.script) {
    const now = new Date();
    await db.insert(schema.message).values({
      id: newId("message"),
      organizationId,
      conversationId: convId,
      direction: "in",
      type: "text",
      text: line,
      status: "delivered",
      waTimestamp: now,
    });
    await db
      .update(schema.conversation)
      .set({ lastInboundAt: now, lastMessageAt: now, updatedAt: now })
      .where(eq(schema.conversation.id, convId));

    // Turno REAL del agente, secuencial y sin debounce (FR-030).
    await runAgentTurn(convId);

    const convRows = await db
      .select({ handoffAt: schema.conversation.handoffAt })
      .from(schema.conversation)
      .where(eq(schema.conversation.id, convId))
      .limit(1);
    if (convRows[0]?.handoffAt) {
      handedOff = true;
      break; // primer handoff → fin del guion
    }
  }

  const messages = await db
    .select()
    .from(schema.message)
    .where(eq(schema.message.conversationId, convId))
    .orderBy(asc(schema.message.createdAt));

  return {
    conversationId: convId,
    handedOff,
    transcript: messages
      .filter((m) => m.text)
      .map((m) => ({
        role: m.direction === "in" ? ("cliente" as const) : ("agente" as const),
        text: m.text!,
      })),
  };
}

async function upsertTestContact(
  organizationId: string,
  persona: Persona
): Promise<string> {
  const db = getDb();
  const inserted = await db
    .insert(schema.contact)
    .values({
      id: newId("contact"),
      organizationId,
      phone: persona.phone,
      waIdentity: persona.phone,
      name: persona.contactName,
      archivedAt: new Date(),
    })
    // Ídem que en el alta manual: desde 014 el índice único incluye `channel`,
    // y un ON CONFLICT que no lo nombra no corresponde a ningún índice. Sin
    // esto, TODA corrida del Laboratorio muere antes de la primera persona.
    .onConflictDoNothing({
      target: [
        schema.contact.organizationId,
        schema.contact.channel,
        schema.contact.waIdentity,
      ],
    })
    .returning();
  if (inserted[0]) return inserted[0].id;
  const rows = await db
    .select({ id: schema.contact.id })
    .from(schema.contact)
    .where(
      and(
        eq(schema.contact.organizationId, organizationId),
        eq(schema.contact.phone, persona.phone)
      )
    )
    .limit(1);
  return rows[0]!.id;
}

async function failRun(
  runId: string,
  organizationId: string,
  error: string
): Promise<void> {
  const db = getDb();
  await db
    .update(schema.agentTestRun)
    .set({ status: "failed", error, finishedAt: new Date() })
    .where(eq(schema.agentTestRun.id, runId));
  publishProgress(organizationId, runId, "failed", 0, PERSONAS.length);
}

function publishProgress(
  organizationId: string,
  runId: string,
  status: string,
  done: number,
  total: number,
  score?: number | null
): void {
  publish(organizationId, {
    type: "lab.run",
    data: { runId, status, progress: { done, total }, score },
  });
}

function isUniqueViolation(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const e = err as { code?: string; cause?: { code?: string } };
  return e.code === "23505" || e.cause?.code === "23505";
}
