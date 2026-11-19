import { asc, eq } from "drizzle-orm";
import { apiError, withCapability, withPage } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { PERSONA_LABELS } from "@/server/lab/personas";

import { isLabEnabled, labDisabledResponse } from "@/server/org-features";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export const GET = withPage("lab", async (session, _req: Request, ctx: Params) => {
  if (!(await isLabEnabled(session.organizationId))) return labDisabledResponse();
  const { id } = await ctx.params;
  const db = getDb();
  const runs = await db
    .select()
    .from(schema.agentTestRun)
    .where(
      scoped(
        schema.agentTestRun.organizationId,
        session.organizationId,
        eq(schema.agentTestRun.id, id)
      )
    )
    .limit(1);
  const run = runs[0];
  if (!run) return apiError(404, "not_found", "Corrida no encontrada");

  const cases = await db
    .select()
    .from(schema.agentTestCase)
    .where(eq(schema.agentTestCase.runId, id))
    .orderBy(asc(schema.agentTestCase.createdAt));

  return Response.json({
    run: {
      id: run.id,
      status: run.status,
      score: run.score,
      error: run.error,
      startedAt: run.startedAt.toISOString(),
      finishedAt: run.finishedAt?.toISOString() ?? null,
    },
    cases: cases.map((c) => ({
      id: c.id,
      persona: c.persona,
      personaLabel: PERSONA_LABELS[c.persona] ?? c.persona,
      status: c.status,
      veredicto: c.veredicto,
      hallazgos: c.hallazgos ?? [],
      transcript: c.transcript ?? [],
    })),
  });
});


  export const DELETE = withCapability("agent_catalog", async (session, _req: Request, ctx: Params) => {
      if (!(await isLabEnabled(session.organizationId))) return labDisabledResponse();
      const { id } = await ctx.params;
      const db = getDb();
      const runs = await db
        .select()
        .from(schema.agentTestRun)
        .where(
                scoped(
                          schema.agentTestRun.organizationId,
                          session.organizationId,
                          eq(schema.agentTestRun.id, id)
                        )
              )
        .limit(1);
      const run = runs[0];
      if (!run) return apiError(404, "not_found", "Corrida no encontrada");
      if (run.status === "running") {
            return apiError(409, "run_in_progress", "No se puede borrar una corrida en curso");
      }
      await db.delete(schema.agentTestRun).where(eq(schema.agentTestRun.id, id));
      return new Response(null, { status: 204 });
  });
