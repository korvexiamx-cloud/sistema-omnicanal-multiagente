/**
 * Datos de la Ficha que se sacan POR CÓDIGO de lo que escribe el cliente (módulo puro).
 *
 * La Ficha la llenaba solo el modelo con `update_lead`, y a veces no lo hacía (se vieron fichas vacías con el
 * presupuesto dicho dos veces). Aquí se reconoce lo que no es ambiguo: correo, teléfono, nombre cuando se presenta y
 * presupuesto. Sin modelo, sin tokens y sin inventar: solo lo que el cliente escribió.
 */

import { budgetFromMessages } from "@/lib/budget";

export type ExtractedFicha = Partial<{
  nombre: string;
  correo: string;
  telefono: string;
  presupuesto: number;
}>;

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/i;

/** Números que NO son un teléfono: pedido, guía de envío, folio, cuenta, tarjeta… */
const NOT_A_PHONE_CONTEXT =
  /\b(pedido|orden|guia|rastreo|folio|factura|ticket|referencia|cuenta|clabe|tarjeta|contrato|expediente|reserva|reservacion|confirmacion|codigo|cotizacion|envio|paquete)\b/;

/**
 * Teléfono: de 10 dígitos (con o sin lada de México +52) o internacional con «+» (8 a 15 dígitos), separado por
 * espacios, puntos o guiones. Un número de pedido, guía o folio no cuenta.
 */
function phoneIn(text: string): string | null {
  const plain = text.normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (NOT_A_PHONE_CONTEXT.test(plain.toLowerCase())) return null;
  const hinted = /\b(tel|telefono|cel|celular|whats|whatsapp|llama(me|r)?|marca|contacto)\b/i.test(plain);
  const digitsOnly = text.replace(/\D/g, "");
  const mostlyDigits = digitsOnly.length >= 10 && digitsOnly.length / Math.max(text.replace(/\s/g, "").length, 1) > 0.7;
  if (!hinted && !mostlyDigits) return null;
  // Internacional explícito: «+57 300 123 4567», «+1 (555) 123-4567».
  const intl = /(?<![\d])\+(?!52[\s-]?\d{10}(?!\d))(\d{1,3})[\s.()-]*(\d[\d\s.()-]{5,16}\d)(?!\d)/.exec(text);
  if (intl) {
    const all = `${intl[1]}${intl[2]}`.replace(/\D/g, "");
    if (all.length >= 8 && all.length <= 15) return `+${all}`;
  }
  const m = /(?<!\d)(?:\+?52[\s-]?)?(\d{2,3}[\s.-]?\d{3,4}[\s.-]?\d{3,4})(?!\d)/.exec(text);
  if (!m) return null;
  const digits = m[1]!.replace(/\D/g, "");
  return digits.length === 10 ? digits : null;
}

/** Palabras que, tras «soy», NO son un nombre («soy de Ciudad A», «soy el dueño»). */
const NOT_A_NAME = new Set([
  "paciente", "alergico", "alergica", "diabetico", "diabetica", "hipertenso", "hipertensa", "mayor", "joven", "menor", "casado",
  "casada", "soltero", "soltera", "local", "foraneo", "foranea", "turista", "extranjero", "extranjera", "empresario", "empresaria",
  "comerciante", "abogado", "abogada", "contador", "contadora", "taxista", "chofer", "albanil", "plomero", "electricista", "pintor",
  "pintora", "jubilado", "jubilada", "pensionado", "pensionada", "invitado", "invitada", "socio", "socia", "familiar", "alumno",
  "alumna", "mesero", "mesera", "cocinero", "cocinera", "repartidor", "repartidora", "vecino", "vecina", "gerente", "encargado",
  "encargada", "propietario", "propietaria", "agente", "asesor", "asesora", "primera", "primer", "ultimo", "ultima", "persona",
  "de", "del", "el", "la", "los", "las", "un", "una", "nuevo", "nueva", "cliente", "dueno", "dueña", "duena", "mecanico", "doctor",
  "doctora", "maestro", "maestra", "ingeniero", "ingeniera", "papa", "mama", "tu", "su", "yo", "muy", "bien", "mexicano", "mexicana",
  "estudiante", "empleado", "empleada", "vendedor", "vendedora", "dentista", "medico", "medica", "padre", "madre", "amigo", "amiga",
]);

function titleCase(s: string): string {
  return s
    .toLowerCase()
    .split(/\s+/)
    .map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : w))
    .join(" ");
}

/**
 * «me llamo Ana López», «mi nombre es carlos», «soy Laura», «le habla Jorge». Con «me llamo» y «mi nombre es» vale
 * aunque lo escriba en minúsculas; con «soy» y «le habla» se exige mayúscula inicial (si no, «soy alérgico a…» o «soy
 * mecánico» pasarían por nombre).
 */
function nameIn(text: string): string | null {
  const m = /\b(me llamo|mi nombre es|mi nombre completo es|soy|le habla)\s+([a-záéíóúñü]+(?:\s+[a-záéíóúñü]+){0,2})/i.exec(
    text.normalize("NFC")
  );
  if (!m) return null;
  const trigger = m[1]!.toLowerCase();
  const words = m[2]!.trim().split(/\s+/);
  const explicit = trigger === "me llamo" || trigger.startsWith("mi nombre");
  // «soy juan» en minúsculas vale cuando es una presentación: el mensaje empieza con «soy…» (o «hola, soy…») y es
  // corto, y la palabra no parece un oficio («soy repartidor»). Una frase larga exige mayúscula inicial.
  const intro = /^\s*(?:(?:hola|buenas(?: tardes| dias| noches)?|buen dia|buenos dias|que tal|hey)[,.!\s]*)?(?:y\s+)?(?:yo\s+)?soy\s/i.test(
    text
  );
  const short = text.trim().split(/\s+/).length <= 10;
  const firstPlain = words[0]!.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const looksLikeTrade = /(ero|era|ista|ante|ente)$/.test(firstPlain) && !/^(valente|vicente|clemente|laurent)/.test(firstPlain);
  const lowercaseOk = trigger === "soy" && intro && short && !looksLikeTrade;
  if (!explicit && !lowercaseOk && !/^[A-ZÁÉÍÓÚÑÜ]/.test(words[0]!)) return null;
  const kept: string[] = [];
  for (const w of words) {
    const plain = w.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    if (kept.length === 0 && NOT_A_NAME.has(plain)) return null;
    // Se corta en conectores: «Ana y quiero…», «Luis de Ciudad A».
    if (["y", "e", "de", "del", "quiero", "necesito", "busco", "para", "que", "con", "en", "por", "vengo", "estoy", "tengo"].includes(plain)) break;
    if (w.length < 2) break;
    kept.push(w);
  }
  if (kept.length === 0) return null;
  return titleCase(kept.join(" ")).slice(0, 60);
}

/** Lo que se puede sacar de UN mensaje del cliente. */
export function extractFichaFromText(text: string | null | undefined): ExtractedFicha {
  const t = (text ?? "").trim();
  if (!t || t.length > 400) return {};
  const out: ExtractedFicha = {};
  const email = EMAIL.exec(t);
  if (email) out.correo = email[0].toLowerCase();
  const phone = phoneIn(t);
  if (phone) out.telefono = phone;
  const name = nameIn(t);
  if (name) out.nombre = name;
  const budget = budgetFromMessages([t]);
  if (budget) out.presupuesto = budget;
  return out;
}

/**
 * Lo que de verdad hay que escribir: el nombre solo si la Ficha no lo tiene (no se pisa lo que ya se sabe o lo que una
 * persona corrigió); lo demás se actualiza solo si cambió. Devuelve {} si no hay nada que guardar.
 */
export function fichaPatch(
  extracted: ExtractedFicha,
  current: Record<string, unknown> | null | undefined
): Record<string, string | number> {
  const cur = current ?? {};
  const has = (key: string) => {
    const v = cur[key];
    return v !== undefined && v !== null && String(v).trim() !== "";
  };
  const patch: Record<string, string | number> = {};
  if (extracted.nombre && !has("nombre")) patch.nombre = extracted.nombre;
  if (extracted.correo && cur.correo !== extracted.correo) patch.correo = extracted.correo;
  if (extracted.telefono && String(cur.telefono ?? "") !== extracted.telefono) patch.telefono = extracted.telefono;
  if (extracted.presupuesto && Number(cur.presupuesto) !== extracted.presupuesto) patch.presupuesto = extracted.presupuesto;
  return patch;
}
