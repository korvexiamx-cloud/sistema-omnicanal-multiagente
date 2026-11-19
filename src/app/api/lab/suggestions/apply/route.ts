import { eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { findSameQuestion } from "@/lib/lab-suggestion";
import { RAW_PROMPT_MAX_LENGTH } from "@/lib/agent-limits";

import { isLabEnabled, labDisabledResponse } from "@/server/org-features";

import { agentCondition } from "@/server/agents/resolve";
export const dynamic = "force-dynamic";

/**
 * Aplica un hallazgo del juez con un click (FR-033). El destino depende de la
 * naturaleza del arreglo: un DATO que falta va al knowledge base (P/R); un
 * COMPORTAMIENTO (tono, debió escalar) va como regla al prompt del agente. El
 * front permite editar el texto antes de guardar; aquí llega el texto final.
 */
const bodySchema = z.discriminatedUnion("destino", [
  z.object({
    destino: z.literal("kb"),
    caseId: z.string().min(1),
    hallazgoIndex: z.number().int().min(0),
    pregunta: z.string().trim().min(1).max(500),
    respuesta: z.string().trim().min(1).max(4000),
  }),
  z.object({
    destino: z.literal("prompt"),
    caseId: z.string().min(1),
    hallazgoIndex: z.number().int().min(0),
    regla: z.string().trim().min(1).max(600),
  }),
]);

const REFUERZOS_HEADER = "REFUERZOS DEL LABORATORIO (prioridad alta):";

/** Agrega una regla al bloque de refuerzos del texto, creándolo si no existe. */
function appendRule(text: string, rule: string): string {
  const line = `- ${rule.replace(/\s+/g, " ").trim()}`;
  const base = text.trimEnd();
  if (base.includes(REFUERZOS_HEADER)) return `${base}\n${line}`;
  return `${base}${base ? "\n\n" : ""}${REFUERZOS_HEADER}\n${line}`;
}

export const POST = withCapability("agent_catalog", async (session, req: Request) => {
  if (!(await isLabEnabled(session.organizationId))) return labDisabledResponse();
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const data = body.data;

  const db = getDb();
  const cases = await db
    .select({ id: schema.agentTestCase.id })
    .from(schema.agentTestCase)
    .where(
      scoped(
        schema.agentTestCase.organizationId,
        session.organizationId,
        eq(schema.agentTestCase.id, data.caseId)
      )
    )
    .limit(1);
  if (!cases[0]) return apiError(404, "not_found", "Caso no encontrado");

  if (data.destino === "prompt") {
    const profiles = await db
      .select()
      .from(schema.agentProfile)
      .where(agentCondition(session.organizationId))
      .limit(1);
    const profile = profiles[0];
    if (!profile) return apiError(404, "not_found", "El agente aún no está configurado");

    // Mismo texto que lee el agente real: en modo prompt libre es el rawPrompt.
    const raw = profile.promptMode === "raw" && !!profile.rawPrompt?.trim();
    const current = raw ? (profile.rawPrompt ?? "") : (profile.instructions ?? "");
    if (current.includes(data.regla)) {
      return Response.json({ destino: "prompt", duplicated: true });
    }
    const next = appendRule(current, data.regla);
    if (raw && next.length > RAW_PROMPT_MAX_LENGTH) {
      return apiError(
        409,
        "prompt_too_long",
        `El prompt llegaría a ${next.length} de ${RAW_PROMPT_MAX_LENGTH} caracteres. Recorta el prompt del agente y vuelve a intentar.`
      );
    }
    await db
      .update(schema.agentProfile)
      .set(raw ? { rawPrompt: next } : { instructions: next })
      .where(
        scoped(
          schema.agentProfile.organizationId,
          session.organizationId,
          eq(schema.agentProfile.id, profile.id)
        )
      );
    return Response.json({ destino: "prompt" }, { status: 201 });
  }

  // Si ya hay una entrada con esa misma pregunta se actualiza su respuesta: no se duplica.
  const existing = await db
    .select({ id: schema.kbEntry.id, question: schema.kbEntry.question })
    .from(schema.kbEntry)
    .where(
      scoped(
        schema.kbEntry.organizationId,
        session.organizationId,
        eq(schema.kbEntry.kind, "qa")
      )
    );
  const same = findSameQuestion(existing, data.pregunta);
  if (same) {
    const updated = await db
      .update(schema.kbEntry)
      .set({ question: data.pregunta, answer: data.respuesta })
      .where(eq(schema.kbEntry.id, same.id))
      .returning();
    return Response.json({ entry: updated[0], updated: true });
  }

  const inserted = await db
    .insert(schema.kbEntry)
    .values({
      id: newId("kbEntry"),
      organizationId: session.organizationId,
      kind: "qa",
      question: data.pregunta,
      answer: data.respuesta,
    })
    .returning();
  return Response.json({ entry: inserted[0] }, { status: 201 });
});
