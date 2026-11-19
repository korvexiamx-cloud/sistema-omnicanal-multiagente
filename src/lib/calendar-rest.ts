/**
 * El DESCANSO entre citas, para pintarlo en el calendario.
 *
 * La disponibilidad (`agenda/availability.ts`) deja libre un respiro DESPUÉS de cada cita ocupada antes de ofrecer la
 * siguiente. Aquí se calcula, para cada cita, cuántos minutos de ese respiro caben en la pantalla: se recorta donde
 * empieza la siguiente cita de la MISMA persona (una cita puesta a mano dentro del respiro no se tapa). Módulo puro:
 * sin React ni BD.
 */

export type RestItem = {
  id: string;
  kind: "session" | "block";
  status: string;
  startMinutes: number;
  durationMinutes: number;
  professional: { id: string } | null;
  location?: { id: string } | null;
};

/** Citas que ocupan agenda y por tanto llevan descanso después (una cancelada o que no asistió ya no ocupa). */
const OCCUPIES = new Set(["agendada", "realizada"]);

const occupies = (b: RestItem) => OCCUPIES.has(b.status);

/**
 * Minutos de descanso que van justo después de cada cita (por id). Solo citas (no bloqueos ni reservas de un lugar)
 * con descanso > 0. `restOf(id)` da el descanso de esa persona; `restOf(null)`, el general del negocio para las citas
 * sin persona asignada (igual que la disponibilidad). Vale cualquier duración (5, 15, 20 min…).
 */
export function restAfter(items: RestItem[], restOf: (professionalId: string | null) => number): Map<string, number> {
  const out = new Map<string, number>();
  for (const b of items) {
    if (b.kind !== "session" || b.location || !occupies(b)) continue;
    const who = b.professional?.id ?? null;
    const rest = Math.max(0, Math.round(restOf(who) || 0));
    if (rest === 0) continue;
    const end = b.startMinutes + b.durationMinutes;
    // La siguiente cosa que ocupa a esa misma persona (cita o bloqueo) a partir del final de esta.
    let next = Infinity;
    for (const o of items) {
      if (o === b || (o.professional?.id ?? null) !== who || !occupies(o)) continue;
      if (o.startMinutes >= end && o.startMinutes < next) next = o.startMinutes;
    }
    const minutes = Math.min(rest, next - end, 24 * 60 - end);
    if (minutes > 0) out.set(b.id, minutes);
  }
  return out;
}
