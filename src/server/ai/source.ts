import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { isKeySource, type KeySource } from "@/lib/ai-source";

/**
 * Fuente (quién paga) de la IA y de la voz de un negocio. Lógica de decisión en
 * `lib/ai-source.ts` (pura); aquí solo se lee y se guarda.
 */

export type OrgSources = { aiSource: KeySource | null; voiceSource: KeySource | null };

export async function getOrgSources(organizationId: string): Promise<OrgSources> {
  const [row] = await getDb()
    .select({ ai: schema.organization.aiSource, voice: schema.organization.voiceSource })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  return {
    aiSource: isKeySource(row?.ai) ? row.ai : null,
    voiceSource: isKeySource(row?.voice) ? row.voice : null,
  };
}

export async function setOrgSources(
  organizationId: string,
  patch: { aiSource?: KeySource | null; voiceSource?: KeySource | null }
): Promise<void> {
  const set: Partial<typeof schema.organization.$inferInsert> = {};
  if (patch.aiSource !== undefined) set.aiSource = patch.aiSource;
  if (patch.voiceSource !== undefined) set.voiceSource = patch.voiceSource;
  if (Object.keys(set).length === 0) return;
  await getDb().update(schema.organization).set(set).where(eq(schema.organization.id, organizationId));
}
