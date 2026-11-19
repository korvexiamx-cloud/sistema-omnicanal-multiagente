/**
 * Notas del agente en el contacto: solo datos útiles de la PERSONA.
 *
 * El modelo a veces anota lo que el sistema ya guarda por su cuenta (el servicio que pide, la cita
 * agendada) o repite con otras palabras una nota que ya existe. Esto las descarta antes de escribir.
 * Módulo puro: lo usa el pipeline y las pruebas.
 */

function normalizeNote(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/^\s*\[ia\]\s*/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// «interesado en X», «quiere X», «pide X»…: solo dicen qué servicio es, que ya queda en la Ficha.
const LEAD_IN = /^(esta )?(interesad[oa]|interes|quiere|quiso|busca|pide|pidio|solicita|solicito|le interesa|desea|necesita|consulta por|pregunta por)( en| por| de)?\s+/;

// «Respondió "Ok" al preguntar por canales»: un acuse de recibo no es un dato de la persona.
const ACK_NOTE = /^(respondio|contesto|dijo|escribio|mando) (ok|okay|si|sip|gracias|vale|listo|entendido|hola|bueno|claro|perfecto)( |$)/;

/** Palabras de relleno que acompañan a un dato de la Ficha («Nombre del contacto: Dena»). */
const FILLER = new Set(["de", "del", "la", "el", "los", "las", "y", "e", "es", "se", "llama", "su", "contacto", "cliente", "nombre", "giro"]);

/** Dos palabras cuentan igual si comparten las primeras 5 letras («cuidar» / «cuidado»). */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  return a.length >= 5 && b.length >= 5 && a.slice(0, 5) === b.slice(0, 5);
}

/**
 * `true` si TODAS las palabras de la nota ya están en los datos que el sistema guarda aparte (Ficha y
 * nombre del contacto): «Giro: cuidar niños» cuando la Ficha ya dice giro = «cuidado de niños».
 */
function restatesFacts(normalized: string, facts: string[]): boolean {
  const known = facts.flatMap((f) => normalizeNote(f).split(" ")).filter(Boolean);
  if (known.length === 0) return false;
  const words = normalized.split(" ").filter((w) => w && !FILLER.has(w));
  if (words.length === 0) return true;
  return words.every((w) => known.some((k) => sameWord(w, k)));
}

/**
 * `true` si la nota no aporta: está vacía, es un acuse («Respondió 'Ok'»), solo nombra un servicio/artículo
 * conocido, repite datos que ya están en la Ficha o el nombre (`facts`: claves y valores sueltos), o ya está
 * (igual o contenida) en las notas del contacto.
 */
export function isRedundantNote(
  note: string,
  existingNotes: string | null | undefined,
  knownNames: string[] = [],
  facts: string[] = []
): boolean {
  const n = normalizeNote(note);
  if (!n) return true;
  if (ACK_NOTE.test(n)) return true;
  if (restatesFacts(n, facts)) return true;
  const bare = n.replace(LEAD_IN, "").trim();
  for (const name of knownNames) {
    const k = normalizeNote(name);
    if (k && (n === k || bare === k)) return true;
  }
  for (const line of (existingNotes ?? "").split("\n")) {
    const e = normalizeNote(line);
    if (!e) continue;
    if (e === n) return true;
    if (n.length >= 12 && e.includes(n)) return true;
  }
  return false;
}

const NL = String.fromCharCode(10);

/**
 * Limpia notas ya guardadas: quita las líneas `[IA]` que no aportan (mismas reglas que al escribir) y las
 * repetidas. Lo que escribió una persona (sin `[IA]`) no se toca jamás. Devuelve `null` si no queda nada.
 */
export function cleanNotes(notes: string | null | undefined, knownNames: string[] = [], facts: string[] = []): string | null {
  const kept: string[] = [];
  for (const line of (notes ?? "").split(NL)) {
    if (!line.trim()) continue;
    if (/^\s*\[ia\]/i.test(line) && isRedundantNote(line, kept.join(NL), knownNames, facts)) continue;
    kept.push(line);
  }
  return kept.length ? kept.join(NL) : null;
}

/** Datos que el sistema ya guarda aparte de las notas: nombre del contacto y Ficha (claves y valores). */
export function factsOf(name: string | null | undefined, ficha: Record<string, unknown> | null | undefined): string[] {
  const out: string[] = [];
  if (name) out.push(name);
  for (const [k, v] of Object.entries(ficha ?? {})) {
    out.push(k.replace(/_/g, " "));
    if (v !== null && v !== undefined) out.push(String(v));
  }
  return out;
}
