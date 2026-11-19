import { eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Las etapas son fijas (`lib/pipeline-fixed.ts`): nombre, orden, tipo y etapa del equipo ya no se editan, y `.strict()`
 * rechaza el intento en vez de ignorarlo en silencio. Solo los textos del agente por etapa siguen siendo del negocio.
 */
const patchSchema = z
  .object({
    agentInstructions: z.string().trim().max(2000).nullable().optional(),
    retargetingMessage: z.string().trim().max(1000).nullable().optional(),
    inactivityMessage: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const PATCH = withCapability("pipeline_edit", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  const db = getDb();
  const updated = await db
    .update(schema.pipelineStage)
    .set({
      ...(body.data.agentInstructions !== undefined
        ? { agentInstructions: body.data.agentInstructions || null }
        : {}),
      ...(body.data.retargetingMessage !== undefined
        ? { retargetingMessage: body.data.retargetingMessage || null }
        : {}),
      ...(body.data.inactivityMessage !== undefined
        ? { inactivityMessage: body.data.inactivityMessage || null }
        : {}),
    })
    .where(
      scoped(
        schema.pipelineStage.organizationId,
        session.organizationId,
        eq(schema.pipelineStage.id, id)
      )
    )
    .returning();
  if (!updated[0]) return apiError(404, "not_found", "Etapa no encontrada");
  return Response.json({ stage: updated[0] });
});
