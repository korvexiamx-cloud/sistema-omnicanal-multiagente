/**
 * ¿La respuesta del agente es SOLO un saludo («¡Hola!», «Buenas tardes 😊»)? Visto en vivo: ante «ke tal, tienen
 * alguna camioneta pa la chamba?» el modelo contestó únicamente «¡Hola!» y el cliente se quedó sin nada. El
 * pipeline usa esto para adjuntar las fichas que mejor encajan con lo que el cliente pidió. Módulo puro y
 * genérico: no sabe de giros.
 */
const GREETING_RE =
  /^[\s¡!¿?.,]*(hola|buen[oa]s(?:\s+(?:d[ií]as|tardes|noches))?|qu[eé] tal|saludos|hey|hello|hi)[\s!¡¿?.,]*[\p{Extended_Pictographic}\uFE0F\u200D\s]*$/iu;

export function isBareGreeting(text: string | null | undefined): boolean {
  const t = (text ?? "").trim();
  return t.length > 0 && t.length <= 40 && GREETING_RE.test(t);
}
