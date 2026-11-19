import { asc } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

export const dynamic = "force-dynamic";

/**
 * Las etapas del pipeline son FIJAS (`lib/pipeline-fixed.ts`): aquí solo se leen. No hay POST: crear, renombrar,
 * reordenar o borrar etapas ya no existe (el método responde 405).
 */
export const GET = withAuth(async (session) => {
  const db = getDb();
  const stages = await db
    .select()
    .from(schema.pipelineStage)
    .where(scoped(schema.pipelineStage.organizationId, session.organizationId))
    .orderBy(asc(schema.pipelineStage.position));
  // La etapa STAFF heredada no se ofrece en ningún selector.
  return Response.json({ stages: stages.filter((s) => !s.isStaff) });
});
