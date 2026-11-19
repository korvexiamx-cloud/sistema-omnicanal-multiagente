import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { isBusinessTypeId, parseEnabledVerticals, utilitiesFor, type Utility } from "@/lib/business-types";
import { createTemplate, listTemplates, type TemplateDto } from "@/server/reports/forms";
import { buildGiroSections } from "@/lib/giro-agent-templates";
import { composePromptSections } from "@/lib/prompt-sections";
import { RAW_PROMPT_MAX_LENGTH } from "@/lib/agent-limits";

/** Giros que esta instancia ofrece (`VERTICALS_ENABLED`); null = los 10 principales de siempre. Se lee en cada llamada. */
export function enabledVerticals(): readonly string[] | null {
  return parseEnabledVerticals(process.env.VERTICALS_ENABLED);
}

/** Giro elegido por el negocio (id de `lib/business-types.ts`) o null = sin elegir. Un id que ya no existe cuenta como null. */
export async function getBusinessType(organizationId: string): Promise<string | null> {
  const rows = await getDb()
    .select({ v: schema.organization.businessType })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  const v = rows[0]?.v ?? null;
  return isBusinessTypeId(v) ? v : null;
}

export async function setBusinessType(organizationId: string, id: string | null): Promise<void> {
  await getDb().update(schema.organization).set({ businessType: id }).where(eq(schema.organization.id, organizationId));
}

/**
 * El formato de Informes que respalda una utilidad. Se busca por nombre (como los formatos sugeridos) y, si el negocio
 * aún no lo tiene, se crea con los campos de la utilidad. Si ya existe uno con ese nombre se respeta tal cual (el
 * negocio pudo ajustarlo).
 */
export async function ensureUtilityTemplate(organizationId: string, userId: string, utility: Utility): Promise<TemplateDto> {
  if (utility.tool) throw new Error(`«${utility.id}» es una calculadora: no tiene formato de Informes`);
  const have = (await listTemplates(organizationId)).find((t) => t.name.toLowerCase() === utility.name.toLowerCase());
  if (have) return have;
  return createTemplate(organizationId, userId, { name: utility.name, description: utility.description, fields: utility.fields });
}

/** Crea los formatos de TODAS las utilidades del giro (al elegirlo). Cada uno falla por separado. */
export async function ensureUtilityTemplates(organizationId: string, userId: string, businessType: string | null): Promise<number> {
  let created = 0;
  // Las calculadoras no son formatos: no hay nada que crear.
  for (const u of utilitiesFor(businessType).filter((x) => !x.tool)) {
    try {
      const before = (await listTemplates(organizationId)).some((t) => t.name.toLowerCase() === u.name.toLowerCase());
      await ensureUtilityTemplate(organizationId, userId, u);
      if (!before) created++;
    } catch (err) {
      console.error("[utilidades] no se pudo crear el formato", u.id, err);
    }
  }
  return created;
}

/**
 * Al fijar el giro de un cliente NUEVO, su agente principal arranca con la base de ese giro (`giro-agent-templates`).
 * Solo si el comportamiento está TOTALMENTE vacío: jamás pisa lo que el negocio ya escribió. Devuelve si lo llenó.
 * Lo llama el administrador al dar de alta o al fijar el giro; elegir giro en sí no toca al agente en ningún otro caso.
 */
export async function seedPrimaryAgentFromGiro(organizationId: string, giro: string | null): Promise<boolean> {
  if (!isBusinessTypeId(giro)) return false;
  const db = getDb();
  const [agent] = await db
    .select({
      id: schema.agentProfile.id,
      promptMode: schema.agentProfile.promptMode,
      rawPrompt: schema.agentProfile.rawPrompt,
      persona: schema.agentProfile.persona,
      objective: schema.agentProfile.objective,
      keyInfo: schema.agentProfile.keyInfo,
      doNot: schema.agentProfile.doNot,
    })
    .from(schema.agentProfile)
    .where(and(eq(schema.agentProfile.organizationId, organizationId), eq(schema.agentProfile.isPrimary, true)))
    .limit(1);
  if (!agent) return false;
  const written = [agent.rawPrompt, agent.persona, agent.objective, agent.keyInfo, agent.doNot].some((v) => (v ?? "").trim() !== "");
  if (written) return false;
  const rawPrompt = composePromptSections(buildGiroSections(giro));
  if (rawPrompt.length > RAW_PROMPT_MAX_LENGTH) return false;
  await db
    .update(schema.agentProfile)
    .set({ promptMode: "raw", rawPrompt })
    .where(and(eq(schema.agentProfile.id, agent.id), eq(schema.agentProfile.organizationId, organizationId)));
  return true;
}
