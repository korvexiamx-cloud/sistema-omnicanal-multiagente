/**
 * ¿Cuántas personas van a la cita? Lo reconoce el CÓDIGO de lo que escribió el cliente (módulo puro).
 *
 * El agente solo sumaba personas si el modelo se acordaba de mandar `people` en `offer_slots`; con «para mi hijo y
 * para mí» a veces no lo hacía y el cliente recibía horarios de UNA persona (y la pregunta rara de «¿en el mismo
 * horario para ambos?»). Con esto la duración y el precio por persona del servicio se aplican siempre.
 *
 * Conservador: solo frases claras de grupo («somos 3», «mi hijo y yo», «para 2 personas»). Una hora («para las 2»,
 * «a las 2 pm») nunca cuenta como personas. Devuelve 1 si no hay un grupo claro.
 */

const WORDS: Record<string, number> = { dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6 };

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const FAMILY = "(?:hij[oa]s?|ninos?|ninas?|esposo|esposa|esposos|pareja|novio|novia|mama|papa|papas|hermano|hermana|hermanos|sobrino|sobrina|abuelo|abuela|amig[oa]s?|primo|prima|familia)";

function numberOf(token: string | undefined): number | null {
  if (!token) return null;
  if (/^\d{1,2}$/.test(token)) return Number(token);
  return WORDS[token] ?? null;
}

function sizeFromText(raw: string): number {
  const t = norm(raw);
  if (!t) return 1;

  // «somos 3», «vamos dos», «iremos 4»
  let m = /\b(?:somos|vamos|iremos|seremos|iriamos)\s+(\d{1,2}|dos|tres|cuatro|cinco|seis)\b(?!\s*(?:pm|am|horas?|de la))/.exec(t);
  if (m) return numberOf(m[1]) ?? 1;

  // «para 2 personas», «para dos clientes», «cita para 3 ninos»
  m = /\bpara\s+(\d{1,2}|dos|tres|cuatro|cinco|seis)\s+(?:personas|clientes|adultos|ninos|ninas|hijos|hijas|chicos|integrantes)\b/.exec(t);
  if (m) return numberOf(m[1]) ?? 1;

  // «mis dos hijos y yo» → 3
  m = new RegExp(`\\bmis\\s+(dos|tres|cuatro|cinco)\\s+${FAMILY}\\s+y\\s+(?:yo|para mi)\\b`).exec(t);
  if (m) return (numberOf(m[1]) ?? 1) + 1;
  m = new RegExp(`\\b(?:yo|para mi)\\s+y\\s+mis\\s+(dos|tres|cuatro|cinco)\\s+${FAMILY}\\b`).exec(t);
  if (m) return (numberOf(m[1]) ?? 1) + 1;

  // «mi hijo y yo», «mi esposa y yo», «yo y mi hijo», «para mi hijo y para mi», «para mi y mi esposa»
  if (new RegExp(`\\b(?:mi|mis)\\s+${FAMILY}\\s+y\\s+(?:yo|para mi|tambien yo|tambien para mi)\\b`).test(t)) return 2;
  if (new RegExp(`\\b(?:yo|para mi|tambien yo)\\s+y\\s+(?:mi|mis|para mi|para)\\s*${FAMILY}\\b`).test(t)) return 2;
  if (new RegExp(`\\bpara\\s+(?:mi|mis)\\s+${FAMILY}\\s+y\\s+(?:para\\s+)?(?:mi|yo)\\b`).test(t)) return 2;

  // «los dos», «los tres» (suele ir tras nombrar a alguien más)
  m = /\b(?:para|cita para|cita a)\s+los\s+(dos|tres|cuatro)\b/.exec(t);
  if (m) return numberOf(m[1]) ?? 1;
  return 1;
}

/**
 * El tamaño del grupo según los mensajes recientes del cliente (del más nuevo al más viejo): el primero que diga
 * un grupo claro. 1 = nadie más.
 */
export function detectPartySize(textsNewestFirst: (string | null | undefined)[]): number {
  for (const raw of textsNewestFirst) {
    if (!raw) continue;
    const n = sizeFromText(raw);
    if (n > 1) return Math.min(n, 10);
  }
  return 1;
}
