import type { NextConfig } from "next";
import { readFileSync } from "node:fs";

// La versión sale de package.json y no de una constante aparte: duplicarla es
// tenerla desactualizada en uno de los dos lados, y justo esta no puede mentir.
const { version } = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8")
) as { version: string };

// Cabeceras de seguridad (también aplican cuando se despliega sin Caddy, p. ej.
// tras el Traefik de Coolify).
//
// CSP completa. Qué se permite y por qué:
//  - scripts: propios + `'unsafe-inline'` (Next inyecta scripts en línea para hidratar; sin nonce por página no hay
//    otra forma) + el SDK de Facebook (Registro Integrado de WhatsApp). `'unsafe-eval'` SOLO en desarrollo.
//  - estilos: propios + en línea (atributos `style` de React/Tailwind). Las fuentes son locales (`next/font/local`).
//  - imágenes y medios: https: (fotos de perfil y adjuntos llegan de la CDN de Meta y de la propia instancia),
//    data: y blob: (vistas previas, notas de voz, descargas).
//  - conexiones (fetch/SSE): la propia instancia + Facebook (el SDK habla con graph/www.facebook.com).
//  - marcos: solo los avisos legales de example.com (visor de Mi plan, que la web permite enmarcar solo desde el
//    CRM), blob: (vista previa de PDF) y los de Facebook del SDK. Nadie puede enmarcar el CRM (frame-ancestors).
//  - object/embed: ninguno; base y formularios: solo la propia instancia.
const isDev = process.env.NODE_ENV !== "production";
const FACEBOOK = "https://*.facebook.com https://*.facebook.net";
export const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} https://connect.facebook.net`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' ${FACEBOOK}${isDev ? " ws: wss:" : ""}`,
  `frame-src 'self' blob: https://example.com ${FACEBOOK}`,
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
].join("; ");

/** CSP de los archivos que sube un negocio y se sirven tal cual (logo, icono): un documento sin permiso de ejecutar nada. */
export const ASSET_CSP = "default-src 'none'; style-src 'unsafe-inline'";

const securityHeaders = [
  { key: "Content-Security-Policy", value: CSP },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=(), payment=()" },
];

/** [ruta vieja, ruta nueva]. Cada PR de la reorganización agrega las suyas. */
const LEGACY_SETTINGS_REDIRECTS: [string, string][] = [
  ["/settings/ai", "/inteligencia/proveedor-ia"],
  ["/settings/automations", "/inteligencia/automatizaciones"],
  ["/settings/whatsapp", "/canales/whatsapp"],
  ["/settings/instagram", "/canales/instagram"],
  ["/settings/messenger", "/canales/messenger"],
  ["/settings/telegram", "/canales/telegram"],
  ["/settings/tiktok", "/canales/tiktok"],
  ["/settings/calls", "/canales/llamadas"],
  ["/settings/email", "/canales/correo"],
  ["/settings/linkedin", "/canales/linkedin"],
  ["/settings/ads", "/canales/anuncios"],
  ["/settings/branding", "/negocio/marca"],
  ["/settings/templates", "/negocio/plantillas"],
  ["/settings/calendar", "/negocio/agenda"],
  ["/settings/payments", "/negocio/metodos-de-pago"],
  ["/settings/team", "/equipo/miembros"],
  ["/settings/roles", "/equipo/roles"],
  ["/settings/audit-log", "/equipo/bitacora"],
  ["/settings/security", "/cuenta/seguridad"],
  // El catálogo vive en Agente de IA → Catálogo.
  ["/settings/catalog", "/agent"],
  // Raíz de Ajustes (ya no existe): a la primera página; si el rol no la ve, su guardia lo manda a la suya.
  ["/settings", "/canales/whatsapp"],
];

const OCR_TRACE_FILES = [
  "./node_modules/.pnpm/@tesseract.js-data+spa@1.0.0/node_modules/@tesseract.js-data/spa/**/*",
  "./node_modules/.pnpm/tesseract.js@6.0.1/node_modules/tesseract.js/**/*",
  "./node_modules/.pnpm/tesseract.js-core@6.1.2/node_modules/tesseract.js-core/**/*",
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    // Volver a una sección vista hace menos de 30 s no pide otra vez al servidor su RSC (instantáneo con
    // atrás/adelante y al alternar entre secciones). Los permisos NO dependen de esto: cada API y cada
    // render nuevo los vuelve a comprobar, y el menú ya oculta lo que el rol no ve.
    staleTimes: { dynamic: 30, static: 180 },
    // Importa solo los íconos usados (lucide-react exporta cientos).
    optimizePackageImports: ["lucide-react"],
  },
  // Rutas viejas de Ajustes → su lugar en el menú lateral (enlaces guardados, correos y marcadores
  // siguen funcionando). Permanentes; Next conserva la query string.
  async redirects() {
    return LEGACY_SETTINGS_REDIRECTS.map(([from, to]) => ({ source: from, destination: to, permanent: true }));
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // El logo del menú y el icono pueden ser un SVG que sube el negocio. Las cabeceras de esta lista PISAN las que pone
      // la ruta, así que sin esta regla el SVG se servía con la CSP general (scripts propios permitidos) y un miembro con
      // permiso de marca podía ejecutar código en la sesión de quien abriera el logo. Aquí queda sin nada que ejecutar.
      { source: "/api/branding/:path*", headers: [{ key: "Content-Security-Policy", value: ASSET_CSP }] },
    ];
  },
  // standalone es para la imagen Docker (Linux). En Windows el trazado crea
  // symlinks que requieren permisos elevados, así que ahí se omite.
  output: process.platform === "win32" ? undefined : "standalone",
  // El paquete `postgres` usa APIs de Node que no deben empaquetarse en el bundle.
  // `pdf-parse`/`pdfjs-dist`/`@napi-rs/canvas` igual: pdfjs-dist necesita
  // `@napi-rs/canvas` para su polyfill de DOMMatrix (usado incluso solo para
  // extraer texto, no nada más para renderizar), pero lo carga con
  // `createRequire(import.meta.url)("@napi-rs/canvas")` — una forma indirecta
  // que el trazador de salida standalone de Next (`@vercel/nft`) no sigue.
  // El fix real está en `src/server/kb/extract.ts` (un import explícito y
  // literal que el trazador sí detecta) + que `@napi-rs/canvas` ahora es
  // dependencia directa del proyecto (antes solo optionalDependency
  // transitiva de pdfjs-dist, sin symlink resoluble en la raíz). Esto de
  // aquí es refuerzo: marcarlos externos evita que Next intente
  // analizarlos/empaquetarlos y en vez de eso copia el paquete completo tal
  // cual a standalone.
  serverExternalPackages: ["postgres", "pdf-parse", "pdfjs-dist", "@napi-rs/canvas", "tesseract.js"],
  // pdfjs-dist NO solo necesita @napi-rs/canvas: también carga en tiempo de
  // ejecución su propio worker (`legacy/build/pdf.worker.mjs`, hermano de
  // `pdf.mjs`) armando la ruta con `GlobalWorkerOptions.workerSrc` — otra
  // forma indirecta que el trazador de standalone no sigue, así que el
  // archivo nunca llegaba a producción ("Setting up fake worker failed:
  // Cannot find module '.../pdf.worker.mjs'", visto en logs tras el primer
  // intento de este fix, que apuntaba a `node_modules/pdfjs-dist/**/*` sin
  // efecto). En vez de perseguir cada asset dinámico uno por uno (cmaps,
  // fuentes estándar, wasm…), se incluye el paquete completo de ambas
  // dependencias para la única ruta que las usa. La clave es la ruta de la
  // API tal cual la resuelve Next (sin el sufijo de archivo "/route").
  //
  // El path apunta a la carpeta REAL dentro de `.pnpm` (no al symlink de
  // primer nivel `node_modules/pdfjs-dist`): el glob interno de Next no
  // sigue symlinks de directorio, así que apuntar al symlink expandía a
  // cero archivos aunque la clave de la ruta fuera correcta — el intento
  // anterior probablemente falló por esto, no por la clave.
  outputFileTracingIncludes: {
    // OCR local (sin IA): el idioma viaja con la imagen, no se descarga en ejecución. Las rutas son las REALES dentro de
    // `.pnpm` (no los symlinks de primer nivel): el glob de Next no sigue symlinks de directorio y, apuntando a
    // `node_modules/@tesseract.js-data/spa`, expandía a cero archivos → en la imagen Docker faltaba `spa.traineddata.gz`,
    // el worker no arrancaba y toda foto salía «el lector de texto no respondió».
    "/api/documents/analyze": OCR_TRACE_FILES,
    "/api/webhooks/**": OCR_TRACE_FILES,
    "/api/kb/upload": [
      "./node_modules/.pnpm/pdfjs-dist@5.4.296/node_modules/pdfjs-dist/**/*",
      "./node_modules/.pnpm/@napi-rs+canvas@0.1.80/node_modules/@napi-rs/canvas/**/*",
    ],
  },
  // Se congelan al construir: el binario lleva dentro de qué código salió, así
  // que no puede mentir en tiempo de ejecución. `SOURCE_COMMIT` lo inyecta
  // Coolify solo; con docker compose se pasa por `--build-arg` y si falta, la
  // app enseña solo la versión.
  env: {
    NEXT_PUBLIC_APP_VERSION: version,
    NEXT_PUBLIC_BUILD_COMMIT: process.env.SOURCE_COMMIT ?? "",
    // Fecha del build (ISO): la «última actualización» que enseña el menú.
    NEXT_PUBLIC_BUILD_DATE: new Date().toISOString(),
  },
};

export default nextConfig;
