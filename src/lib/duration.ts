/**
 * Duración de un servicio a partir del texto libre del Catálogo ("45 min",
 * "1 hora", "1.5 horas", "1h 30", "90 minutos"). Devuelve null si no es una
 * duración de cita (p. ej. "5 días / 4 noches", "8 semanas"): ahí el servicio
 * usa la duración que ya tenía.
 */
export function parseDurationMinutes(text: unknown): number | null {
  if (typeof text !== "string") return null;
  const t = text.toLowerCase().replace(",", ".").trim();
  if (/(d[ií]a|noche|semana|mes|a[nñ]o)/.test(t)) return null;
  const mixed = t.match(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hora|horas)\s*(?:y\s*)?(\d+)\s*(?:m|min|mins|minuto|minutos)?\b/);
  if (mixed) return Math.round(Number(mixed[1]) * 60 + Number(mixed[2]));
  const hours = t.match(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hora|horas)\b/);
  if (hours) return Math.round(Number(hours[1]) * 60);
  const mins = t.match(/(\d+(?:\.\d+)?)\s*(?:m|min|mins|minuto|minutos)\b/);
  if (mins) return Math.round(Number(mins[1]));
  return null;
}
