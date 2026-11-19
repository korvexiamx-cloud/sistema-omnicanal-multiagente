/**
 * Documentos legales del operador (viven en la web example.com). Una sola lista para la pantalla de entrada
 * (enlaces al pie del login y del registro) y para la tarjeta Legal de Mi plan (visor dentro de la app).
 */

export const LEGAL_DOCS = [
  { id: "privacidad", label: "Aviso de privacidad", path: "/politica-de-privacidad" },
  { id: "condiciones", label: "Condiciones de servicio", path: "/condiciones-de-servicio" },
  { id: "cookies", label: "Política de cookies", path: "/politica-de-cookies" },
  { id: "datos", label: "Eliminación de datos", path: "/eliminacion-de-datos" },
] as const;

