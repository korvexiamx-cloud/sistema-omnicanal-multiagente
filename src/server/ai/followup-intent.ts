/**
 * ¿El cliente pidió (explícita o implícitamente) que no le insistamos?
 * Detección por patrones, sin LLM: corre en cada mensaje entrante y no puede
 * fallar ni costar. Ante la duda es mejor callar un seguimiento que
 * insistirle a quien dijo "no".
 */
type FollowupPauseReason = "declined" | "evaluating";

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
}

const DECLINED = [
  /\bno me interesa\b/,
  /\bya no (quiero|me interesa|necesito|deseo)\b/,
  /\bno (quiero|necesito) (nada|el servicio|contratar)\b/,
  /\b(dejame|deja de|dejen de) (en paz|escribir|molestar|contactar)/,
  /\bno me (escribas|escriban|molesten|contacten)\b/,
  /\bno (sigas|sigan|insistas|insistan)\b/,
  /\bno gracias\b/,
];

const EVALUATING = [
  /\bestoy (evaluando|revisando|analizando|valorando|comparando)\b/,
  /\b(lo|la) (voy a )?(pienso|evaluo|reviso|analizo)\b/,
  /\bdejame (ver|pensarlo|pensar|revisarlo|analizarlo)\b/,
  /\b(por ahora|todavia|aun) no (deseo|quiero|voy|estoy|puedo)\b/,
  /\bno deseo (proceder|pagar|contratar|avanzar)\b/,
  /\bno (he|hemos) (decidido|elegido)\b/,
  /\bmas adelante\b/,
  /\bno (me )?(mandes|envies|envien|manden) (el )?(link|enlace|cobro)\b/,
  /\bsolo (quiero|solicito|estoy pidiendo) (informacion|info)\b/,
];

export function detectFollowupPause(
  text: string | null | undefined
): FollowupPauseReason | null {
  if (!text) return null;
  const t = normalize(text);
  if (DECLINED.some((r) => r.test(t))) return "declined";
  if (EVALUATING.some((r) => r.test(t))) return "evaluating";
  return null;
}
