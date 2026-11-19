/**
 * Lógica pura del mensaje privado automático (sin BD ni red): qué comentarios
 * lo disparan y cómo se arma el texto. Aparte para poder probarla.
 */

/** Minúsculas y sin acentos: "Cotización" y "cotizacion" son la misma palabra. */
function fold(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Lista de palabras clave (separadas por coma o salto de línea); vacía = sin filtro. */
export function parseKeywords(raw: string | null | undefined): string[] {
  return (raw ?? "")
    .split(/[,\n]/)
    .map((k) => fold(k.trim()))
    .filter(Boolean);
}

/** ¿El comentario dispara el mensaje? Sin palabras clave, todo comentario lo dispara. */
export function matchesKeywords(commentText: string, rawKeywords: string | null | undefined): boolean {
  const keywords = parseKeywords(rawKeywords);
  if (keywords.length === 0) return true;
  const text = fold(commentText);
  return keywords.some((k) => text.includes(k));
}

/**
 * Nombre de pila para saludar. En Facebook viene el nombre; en Instagram solo
 * el usuario (`laardillamaestra`), que no suena natural — se usa únicamente si
 * parece un nombre de verdad.
 */
export function firstNameFor(channel: "facebook" | "instagram", authorName: string | null): string | null {
  const first = authorName?.trim().split(/\s+/)[0];
  if (!first) return null;
  if (channel === "instagram" && !/^[A-Za-zÀ-ÿ]{2,20}$/.test(first)) return null;
  return first.charAt(0).toUpperCase() + first.slice(1);
}

/** Arma el mensaje: `{nombre}` se reemplaza (o desaparece sin dejar espacios ni comas sueltas). */
export function renderAutoDm(template: string, name: string | null): string {
  const filled = name
    ? template.replace(/\{nombre\}/gi, name)
    : template.replace(/,?\s*\{nombre\}/gi, "");
  return filled.replace(/\s+([,.!?¡¿])/g, "$1").replace(/[ \t]{2,}/g, " ").trim();
}
