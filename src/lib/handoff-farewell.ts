import { DEFAULT_HANDOFF_FAREWELL_TEXT } from "@/lib/ai-fallback";

/**
 * Despedida del traspaso a una persona. Es GENÉRICA (sirve igual a cualquier giro):
 * solo cambia el texto fijo cuando el último mensaje del cliente es una queja o trae
 * datos bancarios; en cualquier otro caso devuelve DEFAULT_HANDOFF_FAREWELL_TEXT.
 */

// Queja o enojo: una disculpa breve antes de pasar con una persona.
const COMPLAINT_RE =
  /(?<![a-záéíóúñ])(p[eé]sim[oa]s?|mal[ií]sim[oa]s?|quejas?|reclamos?|molest[oa]s?|enojad[oa]s?|inconforme|decepcionad[oa]s?|fraude|estafa|abuso)(?![a-záéíóúñ])|mal (trato|servicio|atenci[oó]n)|trato (p[eé]simo|malo)/i;

// Datos que NO deben viajar por el chat: tarjeta, CLABE, NIP, contraseña, CVV.
const SENSITIVE_RE =
  /(?<![a-záéíóúñ])(tarjeta|clabe|cvv|nip|contrase[nñ]a|datos bancarios|n[uú]mero de cuenta)(?![a-záéíóúñ])|(?<!\d)(?:\d[ -]?){13,19}(?!\d)/i;

// La despedida del modelo ya avisa de no mandar datos por el chat.
const NOTICE_PRESENT_RE = /no (me )?(mandes|env[ií]es|compartas)|por (tu )?seguridad/i;

export const SENSITIVE_DATA_FAREWELL_TEXT =
  "Por tu seguridad, no me mandes datos de tu tarjeta ni bancarios por este chat 🙏 Una persona del equipo te atenderá por este mismo chat y te indicará cómo hacerlo de forma segura.";

export const SENSITIVE_NOTICE_TEXT =
  "Por tu seguridad, no me mandes datos de tu tarjeta ni bancarios por este chat 🙏";

export const COMPLAINT_FAREWELL_TEXT =
  "Lamento mucho la mala experiencia 🙏 Te paso con una persona del equipo que te atenderá por este mismo chat.";

// Emergencia que no espera a una conversación (sirve igual a cualquier giro): no poder respirar o tragar, falta de aire, dolor de pecho.
const EMERGENCY_RE =
  /(?<![a-záéíóúñ])(?:(?:no|ni) puedo (?:respirar|tragar)|(?:me )?cuesta(?: mucho)?(?: trabajo)? (?:respirar|tragar)|dificultad (?:para|al) (?:respirar|tragar)|falta de aire|me ahogo|dolor (?:fuerte )?(?:de|en el) pecho)(?![a-záéíóúñ])/i;

export const EMERGENCY_NOTICE_TEXT = "Por favor acude de inmediato a urgencias médicas o llama al 911 🙏";

/**
 * Si el cliente describe una emergencia, el aviso de urgencias va SIEMPRE primero, aunque el modelo haya escrito su propia
 * despedida (esa suele decir solo «aviso a una persona»). Sin despedida (correo) no inventa un mensaje, y si la despedida
 * ya manda a urgencias o al 911 no se repite.
 */
export function withEmergencyNotice(farewell: string | null, lastCustomerText?: string | null): string | null {
  if (!farewell) return farewell;
  if (!EMERGENCY_RE.test((lastCustomerText ?? "").trim())) return farewell;
  if (/\b911\b|urgencias/i.test(farewell)) return farewell;
  return EMERGENCY_NOTICE_TEXT + "\n\n" + farewell;
}

export function handoffFarewellFor(lastCustomerText?: string | null): string {
  const text = (lastCustomerText ?? "").trim();
  if (!text) return DEFAULT_HANDOFF_FAREWELL_TEXT;
  if (SENSITIVE_RE.test(text)) return SENSITIVE_DATA_FAREWELL_TEXT;
  if (COMPLAINT_RE.test(text)) return COMPLAINT_FAREWELL_TEXT;
  return DEFAULT_HANDOFF_FAREWELL_TEXT;
}

/**
 * Cuando el modelo SÍ escribió su despedida, no se reemplaza: solo se le antepone el
 * aviso de seguridad si el cliente ofreció datos bancarios y la despedida no lo trae.
 * Sin despedida (vacía) devuelve lo mismo que recibió, para que el llamador use su default.
 */
export function withSecurityNotice(
  farewell: string | null | undefined,
  lastCustomerText?: string | null
): string | null | undefined {
  if (!farewell) return farewell;
  const text = (lastCustomerText ?? "").trim();
  if (!text || !SENSITIVE_RE.test(text) || NOTICE_PRESENT_RE.test(farewell)) return farewell;
  return `${SENSITIVE_NOTICE_TEXT} ${farewell}`;
}
