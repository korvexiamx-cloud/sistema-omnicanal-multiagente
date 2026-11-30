import { readFile } from "node:fs/promises";
import path from "node:path";

/** Icono fijo de la plataforma, bundleado con la app (no subido). */
const PLATFORM_MARK_PATH = path.join(process.cwd(), "public", "brand", "brand-mark.png");

export const dynamic = "force-dynamic";

/**
 * Cabeceras con las que se sirve CUALQUIER icono, subido o generado.
 *
 * Un SVG que sube el dueño es un documento con permiso de ejecutar guiones si
 * alguien navega a su URL. La CSP lo deja sin nada que ejecutar y `nosniff`
 * impide que el navegador reinterprete el tipo. Cuesta dos cabeceras y quita
 * de la mesa toda esa clase de problema.
 */
function cabeceras(mime: string, cacheable: boolean): HeadersInit {
  return {
    "content-type": mime,
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
    "x-content-type-options": "nosniff",
    // La URL lleva `?v=` y cambia con la marca, así que se puede cachear
    // fuerte. Sin ese sufijo —alguien pidiendo la ruta pelada— no.
    "cache-control": cacheable
      ? "public, max-age=31536000, immutable"
      : "public, max-age=60",
  };
}

/**
 * El icono de la pestaña. **Ruta pública** y **fija**: es el icono de la
 * instancia Sistema Omnicanal, el mismo con o sin sesión y sin importar la
 * organización logueada — un cliente puede cambiar el logo del menú lateral
 * (`Ajustes → Marca`) pero NUNCA el de la pestaña del navegador, que es de
 * el operador, no del negocio.
 */
export async function GET(req: Request) {
  const cacheable = new URL(req.url).searchParams.has("v");
  const buf = await readFile(PLATFORM_MARK_PATH);
  return new Response(new Uint8Array(buf), {
    headers: cabeceras("image/png", cacheable),
  });
}
