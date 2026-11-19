import type { TagDto } from "@/lib/tags";

/** Lo que pinta el tablero de etiquetas. `columns` va por id de etiqueta, más `none` = «Sin etiqueta». */
export type TagBoardData = {
  tags: TagDto[];
  columns: Record<string, string[]>;
  contacts: Record<string, { id: string; name: string; phone: string | null; photoUrl: string | null }>;
  /** Total real de contactos sin etiqueta (la columna solo trae los más recientes). */
  untaggedTotal: number;
  limit: number;
};

export const NO_TAG_COLUMN = "none";

/** Mueve `contactId` de la columna `from` a la `to` en el estado local (optimista); luego el tablero se relee. */
export function applyTagMove(
  columns: Record<string, string[]>,
  contactId: string,
  from: string,
  to: string
): Record<string, string[]> {
  if (from === to) return columns;
  const next: Record<string, string[]> = { ...columns };
  next[from] = (columns[from] ?? []).filter((id) => id !== contactId);
  const target = columns[to] ?? [];
  next[to] = target.includes(contactId) ? target : [contactId, ...target];
  return next;
}
