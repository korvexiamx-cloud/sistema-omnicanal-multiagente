/** Textos y guardias de la bandeja «Ayúdame» (sin dependencias de servidor). */

export const DEFAULT_ASK_OWNER_TEXT = "Déjame confirmarlo y te respondo en un momento.";

const WHO = "(?:due[ñn][oa]s?|jef[ea]s?|gerente|supervisor(?:a)?|encargad[oa]|equipo|direcci[oó]n)";
const LEAK_PATTERNS: RegExp[] = [
  // «le pregunté al dueño», «ya consulté con mi jefe», «consultando con el gerente»
  new RegExp(
    `\\b(?:consult(?:é|e|ando|ar|ado|aré|are)|pregunt(?:é|e|ando|ar|aré|are|ado)|coment(?:é|e|ando))\\s+(?:con\\s+|a\\s+|al\\s+)(?:el\\s+|la\\s+|mi\\s+|mis\\s+|nuestro\\s+|nuestra\\s+)?${WHO}\\b`,
    "i"
  ),
  // «el dueño me dijo / confirmó / autorizó»
  new RegExp(
    `\\b(?:el|la|mi|nuestro|nuestra)\\s+${WHO}\\s+(?:me\\s+)?(?:dijo|dice|confirm\\w+|respond\\w+|indic\\w+|autoriz\\w+|aprob\\w+)`,
    "i"
  ),
];

/**
 * ¿El texto para el cliente delata la consulta interna («le pregunté al dueño», «consulté con mi jefe»)? El
 * cliente solo debe leer «lo confirmo». Solo FRASES de filtración: las palabras sueltas («encargado», «dueño»,
 * «consultar») aparecen en respuestas legítimas («el encargado del área te atiende», «puedes consultar el menú»).
 */
export function leaksConsultation(text: string): boolean {
  return LEAK_PATTERNS.some((re) => re.test(text));
}

/** Mensaje de sistema para un turno normal mientras hay una consulta abierta. */
export function openConsultationNote(question: string): string {
  return `CONSULTA EN CURSO (dato interno, NO se lo reveles al cliente): ya estás confirmando esto: «${question}». NO vuelvas a usar ask_owner por ese tema y no te contradigas: si el cliente insiste o pregunta por eso, dile con naturalidad que sigues confirmándolo y que le avisas en cuanto lo tengas, sin prometer plazos y sin inventar la respuesta. Puedes seguir ayudándole con todo lo demás.`;
}

/** Mensaje de sistema del turno que redacta la respuesta con el dato del dueño. */
export function ownerAnswerNote(question: string, answer: string): string {
  return `RESPUESTA CONFIRMADA (dato interno, es VERDAD y manda sobre cualquier suposición): a la pregunta «${question}» la respuesta es:\n<<<\n${answer}\n>>>\nRedáctale ahora al cliente esa información con tus propias palabras y tu tono de siempre (NO copies el texto literal), breve y directa a lo que preguntó. Di que ya lo confirmaste; NUNCA menciones que se lo preguntaste a alguien (dueño, jefe, equipo). No agregues datos que no estén en la respuesta. Salida: {"action":"reply","text":"..."}`;
}
