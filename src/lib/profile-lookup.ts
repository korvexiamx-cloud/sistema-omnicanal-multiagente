/**
 * Nombre y foto de quien escribe por Messenger o Instagram. Meta NO los entrega siempre: para personas sin rol en la app
 * solo los da si la app tiene aprobado el acceso avanzado («Business Asset User Profile Access» en Messenger,
 * `instagram_manage_messages` en Instagram); si no, responde vacío o con un error. Aquí vive la parte pura: traducir esos
 * errores a algo que el negocio entienda y reconocer el nombre de respaldo.
 */

/** ¿Es el nombre de respaldo («Contacto de Messenger»…), es decir, todavía no tiene nombre real? */
export function isFallbackContactName(name: string | null | undefined): boolean {
  return /^Contacto de [\p{L} ]+$/u.test((name ?? "").trim());
}

type MetaErrorInfo = { status?: number; code?: number | null; subcode?: number | null; message?: string | null };

/** Saca el subcódigo del cuerpo de un error de Graph (`error.error_subcode`). */
export function metaSubcode(details: unknown): number | null {
  const sub = (details as { error?: { error_subcode?: unknown } } | null | undefined)?.error?.error_subcode;
  return typeof sub === "number" ? sub : null;
}

/**
 * El motivo, en palabras. Lo más común, en orden: Meta no tiene aprobado el acceso al perfil (error 100/2018218 o
 * permisos), el token de la página venció (190) o falta un permiso (10/200/3).
 */
export function explainProfileError(channel: "messenger" | "instagram", e: MetaErrorInfo): string {
  const feature =
    channel === "messenger"
      ? "«Business Asset User Profile Access» (acceso avanzado, por revisión de la app en Meta)"
      : "el acceso avanzado a `instagram_manage_messages` (por revisión de la app en Meta)";
  if (e.code === 190 || e.status === 401) {
    return "El token de la conexión venció o fue revocado: reconecta el canal en Canales.";
  }
  if (e.subcode === 2018218) {
    return "Meta no tiene perfil disponible para esta persona (su cuenta se creó con un teléfono o el perfil no es público).";
  }
  if (e.code === 100 || e.code === 10 || e.code === 200 || e.code === 3 || e.status === 403) {
    return `Meta no entrega el nombre ni la foto de esta persona: a la app le falta ${feature}.`;
  }
  if (e.status === 0 || e.status === undefined) return "No se pudo contactar a Meta; se reintenta en el siguiente mensaje.";
  return `Meta respondió ${e.status}${e.message ? `: ${e.message}` : ""}.`;
}

/**
 * Nombre a mostrar a partir de lo que Meta devolvió: nombre y apellido, o el nombre completo, o `@usuario`. Nunca un id.
 * Vacío = no hay nada que mostrar (se queda el nombre de respaldo).
 */
export function pickDisplayName(p: { first_name?: string; last_name?: string; name?: string; username?: string }): string | null {
  const full = [p.first_name, p.last_name]
    .filter((part): part is string => typeof part === "string" && part.trim() !== "")
    .join(" ")
    .trim();
  if (full) return full;
  if (p.name?.trim()) return p.name.trim();
  if (p.username?.trim()) return `@${p.username.trim().replace(/^@/, "")}`;
  return null;
}
