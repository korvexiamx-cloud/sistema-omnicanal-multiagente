/**
 * ¿El cliente tiene prisa? Regla pura (sin modelo, sin BD), la usa el motor de agenda cuando no hay horarios para el
 * día que pidió: ante la prisa, «no tengo horarios» seco no es una respuesta; se reconoce y se da el primer horario
 * real. Es neutral de giro: solo reconoce palabras de prisa, nunca orienta sobre temas médicos ni de emergencia.
 */

export type Urgency = "rush";

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const RUSH = /\b(urgente|urgencia|urgencias|emergencia|lo antes posible|hoy mismo|ahorita mismo|cuanto antes|de inmediato)\b/;

/**
 * Mira los mensajes recientes del cliente (del más nuevo al más viejo). Solo cuentan los dos más recientes: una
 * prisa de hace rato ya no manda. null = nada de eso.
 */
export function detectUrgency(textsNewestFirst: Array<string | null | undefined> | undefined): Urgency | null {
  for (const raw of (textsNewestFirst ?? []).slice(0, 2)) {
    if (raw && RUSH.test(norm(raw))) return "rush";
  }
  return null;
}
