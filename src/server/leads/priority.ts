import type { PriorityValue } from "@/lib/types";

/**
 * Prioridad de cierre del lead: etiquetas y orden.
 *
 * El valor lo calcula el código (`lib/lead-priority.ts`, aplicado por `priority-refresh.ts`): nadie la captura a mano,
 * así que siempre refleja la etapa, las citas, los cobros pendientes y la actividad del trato. NULL = sin prioridad
 * (STAFF, PERDIDO, o un CLIENTE sin nada pendiente), no "media".
 */

export const PRIORITY_VALUES: readonly PriorityValue[] = ["alta", "media", "baja"];

export const PRIORITY_LABELS: Record<PriorityValue, string> = {
  alta: "Alta",
  media: "Media",
  baja: "Baja",
};

export function isPriority(v: unknown): v is PriorityValue {
  return typeof v === "string" && (PRIORITY_VALUES as readonly string[]).includes(v);
}

/** Orden de trabajo: alta primero, y lo que no tiene prioridad va al final. */
const PRIORITY_RANK: Record<PriorityValue, number> = {
  alta: 0,
  media: 1,
  baja: 2,
};

export function priorityRank(value: PriorityValue | null): number {
  return value ? PRIORITY_RANK[value] : 3;
}

/**
 * Ordena por prioridad y, a igualdad, deja el orden que traía. Los leads sin
 * prioridad quedan al final: no son urgentes, pero tampoco se esconden.
 */
export function byPriority<T extends { priority: PriorityValue | null }>(
  leads: readonly T[]
): T[] {
  return [...leads].sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority));
}
