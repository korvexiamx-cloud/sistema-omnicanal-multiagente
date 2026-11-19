import { z } from "zod";
import { BUSINESS_TYPES, featuredBusinessTypes, isBusinessTypeId, isSelectableBusinessType } from "@/lib/business-types";
import { AiConnectionError, testAiConnection } from "@/lib/ai";
import { deleteAiCredentials, saveAiCredentials } from "@/server/ai/credentials";
import { getOrgSources, setOrgSources } from "@/server/ai/source";
import { enabledVerticals, getBusinessType, seedPrimaryAgentFromGiro, setBusinessType } from "@/server/business-type";
import { logAudit } from "@/server/audit/log";

/**
 * Operaciones del administrador con más lógica que una sola función de `clients.ts`. Las comparten las rutas
 * `/api/admin/*` (automatización) y las acciones de servidor del panel interno: un solo lugar, un solo comportamiento.
 */

type Actor = { userId: string; email: string };

export type BusinessTypeOption = { id: string; label: string; examples: string; utilities: number; featured?: boolean; featuredLabel?: string };

/** Giros para el selector: los principales (`types`) y, aparte, los anteriores (`legacy`) que solo se muestran si el cliente ya tiene uno. */
export function listBusinessTypeOptions(): { types: BusinessTypeOption[]; legacy: { id: string; label: string }[] } {
  const offered = featuredBusinessTypes(enabledVerticals());
  const featuredIds = new Set(offered.map((f) => f.id));
  const item = (b: (typeof BUSINESS_TYPES)[number]) => ({ id: b.id, label: b.label, examples: b.examples, utilities: b.utilities.length });
  const types = offered.flatMap((f) => {
    const b = BUSINESS_TYPES.find((t) => t.id === f.id);
    return b ? [{ ...item(b), featured: true, featuredLabel: f.label }] : [];
  });
  const legacy = BUSINESS_TYPES.filter((b) => !featuredIds.has(b.id))
    .sort((a, b) => a.label.localeCompare(b.label, "es"))
    .map((b) => ({ id: b.id, label: b.label }));
  return { types, legacy };
}

/** Fija el giro de un cliente; si su agente principal está en blanco, se llena con la base del giro. */
export async function setClientBusinessTypeOp(
  actor: Actor,
  id: string,
  next: string | null
): Promise<{ ok: true; agentSeeded: boolean } | { ok: false; code: string; message: string }> {
  if (next !== null && !isBusinessTypeId(next)) return { ok: false, code: "invalid_business_type", message: "Ese giro no existe" };
  if (next !== null && !isSelectableBusinessType(next, enabledVerticals()) && next !== (await getBusinessType(id))) {
    return { ok: false, code: "business_type_unavailable", message: "Ese giro ya no se ofrece: elige uno de los 10 principales" };
  }
  await setBusinessType(id, next);
  const seeded = await seedPrimaryAgentFromGiro(id, next);
  await logAudit({
    organizationId: id,
    actor: { userId: actor.userId },
    action: "organization.business_type_changed",
    entityType: "organization",
    entityId: id,
    metadata: { businessType: next, by: "admin", agentSeeded: seeded },
  });
  return { ok: true, agentSeeded: seeded };
}

export const aiKeySchema = z.object({
  apiKey: z.string().trim().min(1),
  model: z.string().trim().min(1).default("gpt-4o-mini"),
});

/** Prueba y guarda la API de IA que el OPERADOR carga para un cliente; pasa «sin elegir» / «propia» a «del operador». */
export async function setClientAiKeyOp(
  actor: Actor,
  id: string,
  input: { apiKey: string; model?: string }
): Promise<{ ok: true } | { ok: false; message: string }> {
  const body = aiKeySchema.parse(input);
  try {
    await testAiConnection({ provider: "openai", apiKey: body.apiKey, baseUrl: null });
  } catch (err) {
    if (err instanceof AiConnectionError) return { ok: false, message: err.message };
    throw err;
  }
  await saveAiCredentials({ organizationId: id, provider: "openai", apiKey: body.apiKey, model: body.model, providedBy: "operator" });
  const { aiSource } = await getOrgSources(id);
  if (aiSource === "pendiente" || aiSource === "own") await setOrgSources(id, { aiSource: "operator" });
  await logAudit({
    organizationId: id,
    actor: { userId: actor.userId, email: actor.email },
    action: "admin.ai_key.put",
    entityType: "organization",
    entityId: id,
  });
  return { ok: true };
}

export async function clearClientAiKeyOp(actor: Actor, id: string): Promise<void> {
  await deleteAiCredentials(id);
  await logAudit({
    organizationId: id,
    actor: { userId: actor.userId, email: actor.email },
    action: "admin.ai_key.delete",
    entityType: "organization",
    entityId: id,
  });
}
