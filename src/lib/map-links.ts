import { z } from "zod";

/**
 * Enlaces de mapas de una ubicación. Solo https hacia los dominios reales de
 * Google Maps o Apple Maps: el enlace se le manda tal cual al cliente, así que
 * no debe poder apuntar a otro sitio.
 */

const GOOGLE_HOSTS = [
  "google.com",
  "www.google.com",
  "maps.google.com",
  "goo.gl",
  "maps.app.goo.gl",
  "g.co",
  "google.com.mx",
  "www.google.com.mx",
  "maps.google.com.mx",
];
const APPLE_HOSTS = ["maps.apple.com", "maps.apple"];

type MapKind = "google" | "apple";

export function validateMapUrl(raw: string, kind: MapKind): { ok: true; url: string } | { ok: false; message: string } {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return { ok: false, message: "El enlace no es válido." };
  }
  if (u.protocol !== "https:") return { ok: false, message: "El enlace debe empezar con https://" };
  const host = u.hostname.toLowerCase();
  const hosts = kind === "google" ? GOOGLE_HOSTS : APPLE_HOSTS;
  if (!hosts.includes(host)) {
    return {
      ok: false,
      message: kind === "google" ? "Pega un enlace de Google Maps (maps.google.com o maps.app.goo.gl)." : "Pega un enlace de Mapas de Apple (maps.apple.com).",
    };
  }
  // En google.com solo la ruta /maps sirve como enlace de ubicación.
  if ((host === "google.com" || host === "www.google.com" || host.startsWith("google.com.") || host.startsWith("www.google.com.")) && !u.pathname.startsWith("/maps")) {
    return { ok: false, message: "Pega un enlace de Google Maps (debe contener /maps)." };
  }
  return { ok: true, url: u.toString() };
}

/**
 * Versión corta de un enlace de mapa para mandarlo por chat. Los enlaces de
 * Apple Maps traen coordenadas, dirección y `_provider`, pero con el `place-id`
 * basta para abrir el lugar; lo demás solo lo hace larguísimo. Si no hay
 * `place-id` (o no es Apple Maps) se manda tal cual.
 */
export function shortMapUrl(raw: string | null | undefined): string | null {
  const url = raw?.trim();
  if (!url) return null;
  try {
    const u = new URL(url);
    if (APPLE_HOSTS.includes(u.hostname.toLowerCase())) {
      const placeId = u.searchParams.get("place-id");
      if (placeId) return `https://maps.apple.com/place?place-id=${encodeURIComponent(placeId)}`;
    }
  } catch {
    /* enlace raro: se manda como está */
  }
  return url;
}

/** Para zod: texto vacío o null = sin enlace; si trae algo, debe ser válido. */
export const mapUrlSchema = (kind: MapKind) =>
  z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .superRefine((v, ctx) => {
      if (!v) return;
      const r = validateMapUrl(v, kind);
      if (!r.ok) ctx.addIssue({ code: "custom", message: r.message });
    });

export const MAX_FEATURES = 20;
export const featuresSchema = z.array(z.string().trim().min(1).max(60)).max(MAX_FEATURES);
