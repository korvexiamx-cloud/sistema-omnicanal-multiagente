/**
 * ¿Esta cita está EN CURSO ahora mismo? Es una sesión agendada (no un bloqueo, ni cancelada, ni no-show) cuyo
 * horario incluye el instante actual: desde que empieza (inclusive) hasta que termina (exclusivo). Sin tope: todas
 * las que coincidan en ese momento cuentan, sean 1, 2 o 20.
 */
export type LiveCheck = {
  kind: "session" | "block";
  status: "agendada" | "realizada" | "no_show" | "cancelada";
  scheduledAtUtc: string;
  durationMinutes: number;
};

export function isInProgress(b: LiveCheck, nowMs: number): boolean {
  if (b.kind !== "session" || b.status !== "agendada") return false;
  const start = Date.parse(b.scheduledAtUtc);
  if (Number.isNaN(start)) return false;
  return nowMs >= start && nowMs < start + b.durationMinutes * 60_000;
}

/** Deja primero las que están en curso (para que no queden escondidas tras un «+N más»); el resto, en su orden. */
export function liveFirst<T extends LiveCheck>(items: readonly T[], nowMs: number): T[] {
  const live = items.filter((b) => isInProgress(b, nowMs));
  return [...live, ...items.filter((b) => !isInProgress(b, nowMs))];
}

/** Cuántos días hacia atrás se cuentan las citas sin resolver: más viejas ya no avisan (se resuelven desde la Lista). */
export const PENDING_LOOKBACK_DAYS = 14;

/**
 * ¿Esta cita YA TERMINÓ y nadie la ha resuelto? Es una sesión agendada (no un bloqueo, ni cancelada, no-show o
 * realizada) cuyo horario ya pasó, de hace no más de `PENDING_LOOKBACK_DAYS`. Es lo que el dueño debe cerrar: «se
 * realizó» (y se registra la venta), «no asistió» o «cancelar».
 */
export function isPendingResolution(b: LiveCheck, nowMs: number): boolean {
  if (b.kind !== "session" || b.status !== "agendada") return false;
  const start = Date.parse(b.scheduledAtUtc);
  if (Number.isNaN(start)) return false;
  const end = start + b.durationMinutes * 60_000;
  return end <= nowMs && end >= nowMs - PENDING_LOOKBACK_DAYS * 86_400_000;
}

/** Texto del LED de Citas: «1 cita en curso · 2 por resolver». */
export function citasAlertText(enCurso: number, porResolver: number): string {
  const parts: string[] = [];
  if (enCurso > 0) parts.push(`${enCurso} ${enCurso === 1 ? "cita en curso" : "citas en curso"}`);
  if (porResolver > 0) parts.push(`${porResolver} por resolver`);
  return parts.join(" · ");
}
