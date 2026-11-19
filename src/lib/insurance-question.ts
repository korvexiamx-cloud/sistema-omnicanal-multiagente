/**
 * «¿Aceptan seguro?» — una pregunta lateral común en cualquier giro (salud, autos, viajes, casas). Si el negocio no
 * escribió nada sobre seguros en su Conocimiento ni en su Catálogo, el modelo no puede contestarla y a veces la ignora
 * para seguir con otro tema: entonces la contesta el CÓDIGO con honestidad, sin afirmar que sí ni que no.
 * Sin vocabulario de ningún giro: solo palabras de seguros.
 */

const NORM = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

const INSURANCE_WORD = /\b(seguros?|aseguradoras?|asegurad[oa]s?|insurance|medicare|medicaid|gnp|axa|metlife|bupa)\b/;
const QUESTION_CUE = /\b(acept\w*|trabaj\w*|manej\w*|reciben|cubre\w*|cubren|cobertura|hay|tienen|sirve|sirven|puedo|podemos|usar|conv(?:enio|enios)|take|accept|cover)\b|\?/;

/** ¿El cliente pregunta por seguros (aceptan, cubre, trabajan con…)? */
export function asksAboutInsurance(text: string | null | undefined): boolean {
  if (!text) return false;
  const t = NORM(text);
  return INSURANCE_WORD.test(t) && QUESTION_CUE.test(t);
}

/** ¿El negocio ya escribió algo sobre seguros en el texto que se le pasa (conocimiento, catálogo)? */
export function mentionsInsurance(text: string | null | undefined): boolean {
  return !!text && INSURANCE_WORD.test(NORM(text));
}

/** La respuesta fija: honesta, sin inventar, sin decir a quién se consulta (ver `consultations/guard.ts`). */
export const INSURANCE_UNKNOWN_TEXT =
  "Sobre el seguro: no tengo a la mano si lo aceptan o cómo funciona la cobertura. Lo confirmo y te aviso en un momento. 🙏";
