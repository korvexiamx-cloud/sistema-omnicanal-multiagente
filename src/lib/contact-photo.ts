/**
 * URL interna de la foto de un contacto (la sirve `/api/contacts/[id]/photo`
 * desde el volumen propio). Lleva `v=` con la fecha del cambio para que el
 * navegador no se quede con una foto vieja. null = sin foto → iniciales.
 */
export function contactPhotoUrl(c: {
  id: string;
  photoPath: string | null;
  photoUpdatedAt: Date | null;
}): string | null {
  if (!c.photoPath) return null;
  return `/api/contacts/${c.id}/photo?v=${c.photoUpdatedAt?.getTime() ?? 0}`;
}

/** Frecuencia máxima del refresco desde el canal. */
export const PHOTO_REFRESH_MS = 7 * 24 * 60 * 60 * 1000;
/** Contacto sin foto: se reintenta cada hora (el canal pudo fallar o faltar un permiso). */
export const PHOTO_RETRY_MS = 60 * 60 * 1000;
