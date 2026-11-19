/**
 * Varias personas en una misma cita. La cita sigue siendo de quien la agenda (el contacto); las personas que van
 * son un número y, si se quiere, sus nombres. Cada servicio decide si el grupo cambia algo:
 *
 *  - `extraMinutesPerPerson` (0 = el grupo no alarga la cita): minutos que suma cada persona después de la primera.
 *    Para «el doble de gente, el doble de tiempo» se pone igual a la duración del servicio.
 *  - `pricePerPerson` (false = precio fijo): el monto se multiplica por el número de personas.
 *
 * Con los valores de fábrica (0 y false) nada cambia respecto a una cita de una sola persona.
 */
export const MAX_PARTY = 50;

/** Entero de 1 a MAX_PARTY; cualquier otra cosa (vacío, texto, decimales raros) vale 1. */
export function normalizeParty(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 1;
  return Math.min(MAX_PARTY, Math.max(1, Math.round(n)));
}

/** Duración total de la cita: la del servicio más lo que suma cada persona extra. */
export function partyMinutes(baseMinutes: number, extraMinutesPerPerson: number, people: number): number {
  const extra = Math.max(0, Math.round(extraMinutesPerPerson || 0));
  return baseMinutes + extra * (normalizeParty(people) - 1);
}

/** Monto de la cita: el del servicio, multiplicado por las personas si el servicio cobra por persona. */
export function partyAmount(cents: number, pricePerPerson: boolean, people: number): number {
  return pricePerPerson ? cents * normalizeParty(people) : cents;
}

/** Texto corto para pantalla: «2 personas», o vacío si va una sola. */
export function partyLabel(people: number): string {
  const n = normalizeParty(people);
  return n > 1 ? `${n} personas` : "";
}
