import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { ModuleDef, ModuleEvent } from "@/modules/types";

/**
 * Runtime de módulos por cuenta. ÚNICO archivo del núcleo que conoce el registro `src/modules/`.
 * El núcleo solo llama `emitModuleEvent` (desde `dispatchEvent`); jamás pregunta por giro ni por módulo.
 */

const TTL_MS = 30_000;
const cache = new Map<string, { ids: string[]; at: number }>();

export async function enabledModuleIds(organizationId: string): Promise<string[]> {
  const hit = cache.get(organizationId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.ids;
  const row = (
    await getDb()
      .select({ modules: schema.organization.modules })
      .from(schema.organization)
      .where(eq(schema.organization.id, organizationId))
      .limit(1)
  )[0];
  const ids = Array.isArray(row?.modules) ? row.modules.filter((m): m is string => typeof m === "string") : [];
  cache.set(organizationId, { ids, at: Date.now() });
  return ids;
}

/** Entrega un evento SOLO a los módulos activos; cada fallo queda aislado. Sin BD (testeable). */
export async function runModuleHandlers(
  registry: readonly ModuleDef[],
  activeIds: readonly string[],
  organizationId: string,
  event: ModuleEvent,
  data: unknown
): Promise<void> {
  for (const mod of registry) {
    if (!activeIds.includes(mod.id)) continue;
    const handler = mod.on[event];
    if (!handler) continue;
    try {
      await handler({ organizationId, event, data });
    } catch (err) {
      console.warn(`[modulos] ${mod.id} falló en ${event}`, err);
    }
  }
}

/** Best-effort: nunca lanza. Sin módulos activos no importa el registro. */
export async function emitModuleEvent(organizationId: string, event: ModuleEvent, data: unknown): Promise<void> {
  try {
    const ids = await enabledModuleIds(organizationId);
    if (ids.length === 0) return;
    const { MODULES } = await import("@/modules");
    await runModuleHandlers(MODULES, ids, organizationId, event, data);
  } catch (err) {
    console.warn("[modulos] no se pudo despachar", event, err);
  }
}

/** Guarda los módulos de una cuenta (súper-admin). Devuelve los ids desconocidos, sin escribir nada, si los hay. */
export async function setOrganizationModules(
  organizationId: string,
  ids: string[]
): Promise<{ ok: true; modules: string[] } | { ok: false; unknown: string[] }> {
  const { MODULES } = await import("@/modules");
  const known = new Set(MODULES.map((m) => m.id));
  const unique = [...new Set(ids)];
  const unknown = unique.filter((id) => !known.has(id));
  if (unknown.length > 0) return { ok: false, unknown };
  await getDb()
    .update(schema.organization)
    .set({ modules: unique.length > 0 ? unique : null })
    .where(eq(schema.organization.id, organizationId));
  cache.delete(organizationId);
  return { ok: true, modules: unique };
}
