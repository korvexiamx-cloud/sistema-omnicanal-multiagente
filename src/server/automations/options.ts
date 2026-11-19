import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { listSendableItems } from "@/server/catalog/manual-send";
import { catalogEnabled } from "@/server/catalog/flag";
import { listShareOptions } from "@/server/inbox/share";
import { listTags } from "@/server/tags/service";

/**
 * Lo que los editores de macros y flujos ofrecen en sus selectores: etiquetas, etapas, artículos del Catálogo,
 * ubicaciones, perfiles que se muestran a clientes y miembros del equipo. Todo de UNA organización.
 */
type AutomationOptions = {
  tags: { id: string; name: string }[];
  stages: { id: string; name: string; kind: "open" | "won" | "lost" }[];
  catalog: { id: string; name: string }[];
  locations: { id: string; name: string }[];
  profiles: { userId: string; name: string }[];
  members: { userId: string; name: string }[];
};

export async function listAutomationOptions(organizationId: string): Promise<AutomationOptions> {
  const db = getDb();
  const [tags, stages, items, share, members] = await Promise.all([
    listTags(organizationId),
    db
      .select({ id: schema.pipelineStage.id, name: schema.pipelineStage.name, kind: schema.pipelineStage.kind, isStaff: schema.pipelineStage.isStaff })
      .from(schema.pipelineStage)
      .where(scoped(schema.pipelineStage.organizationId, organizationId))
      .orderBy(asc(schema.pipelineStage.position)),
    catalogEnabled() ? listSendableItems(organizationId) : Promise.resolve([]),
    listShareOptions(organizationId),
    db
      .select({ userId: schema.member.userId, name: schema.user.name })
      .from(schema.member)
      .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
      .where(eq(schema.member.organizationId, organizationId))
      .orderBy(asc(schema.user.name)),
  ]);
  return {
    tags: tags.map((t) => ({ id: t.id, name: t.name })),
    stages: stages.filter((s) => !s.isStaff).map((s) => ({ id: s.id, name: s.name, kind: s.kind })),
    catalog: items.map((i) => ({ id: i.id, name: i.name })),
    locations: share.locations.map((l) => ({ id: l.id, name: l.name })),
    profiles: share.profiles.map((p) => ({ userId: p.userId, name: p.name })),
    members,
  };
}
