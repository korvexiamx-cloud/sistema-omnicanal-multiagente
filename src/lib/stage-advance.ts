/**
 * Reglas puras para «avanzar» un trato de etapa sin que el CÓDIGO lo mande a donde no debe.
 *
 * STAFF es de tipo `open` (con `isStaff`) y va después de CLIENTE: sin excluirla, «la siguiente etapa abierta» de un
 * trato en INTERESADO que agenda una cita era STAFF, y el cliente terminaba en la columna del equipo.
 */
type AdvanceStage = { id: string; position: number; kind: "open" | "won" | "lost"; isStaff?: boolean };

/** Etapas de venta por las que un trato avanza solo: abiertas y que no son del equipo, en orden. */
function advanceableStages<T extends AdvanceStage>(stages: T[]): T[] {
  return stages.filter((s) => s.kind === "open" && !s.isStaff).sort((a, b) => a.position - b.position);
}

/** La siguiente etapa de venta después de la actual, o null (ya está en la última, o en una ancla/STAFF). */
export function nextOpenStage<T extends AdvanceStage>(stages: T[], currentStageId: string): T | null {
  const current = stages.find((s) => s.id === currentStageId);
  if (!current) return null;
  return advanceableStages(stages).find((s) => s.position > current.position) ?? null;
}

/** ¿Puede ser destino fijo de «etapa al agendar»? No una perdida (pide motivo) ni la del equipo. */
export function isBookingTarget(stage: Pick<AdvanceStage, "kind" | "isStaff">): boolean {
  return stage.kind !== "lost" && !stage.isStaff;
}
