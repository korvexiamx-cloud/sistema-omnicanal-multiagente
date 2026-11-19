/**
 * Validación de los datos que el AGENTE guarda en la Ficha (no la del dueño: él
 * puede escribir lo que quiera). Un teléfono de 7 dígitos o un correo sin «@»
 * que el cliente tecleó mal no deben quedar como dato bueno: se descartan y el
 * agente, por prompt, ya sabe que tiene que pedirlo de nuevo.
 *
 * Genérico: se decide por el NOMBRE de la clave (teléfono, celular, correo…),
 * no por el giro del negocio.
 */

type FichaIn = Record<string, string | number | boolean>;

const PHONE_KEY = /(^|_)(tel|telefono|celular|cel|movil|whatsapp|whats|phone|mobile)(_|$)/i;
const EMAIL_KEY = /(^|_)(correo|email|mail|e_mail)(_|$)/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const plainKey = (k: string) =>
  k
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[\s-]+/g, "_");

/** Teléfono mexicano a 10 dígitos («+52 686 123 4567», «52 1 686…») o null si no lo es. */
export function normalizeMxPhone(raw: string): string | null {
  let d = raw.replace(/\D/g, "");
  if (d.length === 13 && d.startsWith("521")) d = d.slice(3);
  else if (d.length === 12 && d.startsWith("52")) d = d.slice(2);
  return d.length === 10 ? d : null;
}

export function isValidEmail(raw: string): boolean {
  return EMAIL_RE.test(raw.trim());
}

/**
 * Devuelve la ficha lista para guardar y las claves descartadas por formato.
 * Los teléfonos válidos se guardan normalizados a 10 dígitos.
 */
export function validateAgentFicha(ficha: FichaIn | null | undefined): {
  ficha: FichaIn;
  rejected: string[];
} {
  const out: FichaIn = {};
  const rejected: string[] = [];
  for (const [key, value] of Object.entries(ficha ?? {})) {
    const k = plainKey(key);
    if (typeof value === "string" && PHONE_KEY.test(k)) {
      const phone = normalizeMxPhone(value);
      if (phone) out[key] = phone;
      else rejected.push(key);
      continue;
    }
    if (typeof value === "string" && EMAIL_KEY.test(k)) {
      if (isValidEmail(value)) out[key] = value.trim();
      else rejected.push(key);
      continue;
    }
    out[key] = value;
  }
  return { ficha: out, rejected };
}
