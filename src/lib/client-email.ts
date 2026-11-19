/**
 * El correo de un cliente, para invitarlo a su cita por Google Calendar. Módulo puro: sin BD ni red.
 *
 * El correo vive en la ficha del contacto (clave libre: el agente suele guardarlo como `correo` o `email`), así que
 * aquí se reconoce bajo las claves habituales y se valida antes de mandarle una invitación.
 */

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/i;
const FICHA_KEYS = ["correo", "email", "e_mail", "e-mail", "mail", "correo_electronico", "correo_electrónico"];

/** El primer correo válido que aparece en un texto (en minúsculas), o null. */
export function extractEmail(text: string | null | undefined): string | null {
  const m = EMAIL_RE.exec(text ?? "");
  if (!m) return null;
  const email = m[0].toLowerCase();
  return email.length <= 254 ? email : null;
}

/** El correo guardado en la ficha de un contacto, si hay uno válido. */
export function emailFromFicha(ficha: Record<string, unknown> | null | undefined): string | null {
  if (!ficha) return null;
  for (const key of Object.keys(ficha)) {
    if (!FICHA_KEYS.includes(key.trim().toLowerCase())) continue;
    const v = ficha[key];
    if (typeof v !== "string") continue;
    const email = extractEmail(v);
    if (email) return email;
  }
  return null;
}
