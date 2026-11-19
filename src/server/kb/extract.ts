import { isIP } from "node:net";
import { lookup } from "node:dns/promises";
import * as cheerio from "cheerio";

/** Cap por documento: mismo orden de magnitud que el aviso de `/api/kb/size`. */
/** Lo que se guarda de una fuente. Ya no es lo que se le da al agente: eso lo decide la búsqueda por fragmentos. */
export const MAX_DOC_CHARS = 300_000;

function truncate(text: string): string {
  const clean = text.trim();
  if (clean.length <= MAX_DOC_CHARS) return clean;
  return `${clean.slice(0, MAX_DOC_CHARS)}\n\n[…contenido truncado a ${MAX_DOC_CHARS.toLocaleString("es-MX")} caracteres]`;
}

export class ExtractError extends Error {}

/**
 * Guardas anti-SSRF para `extractUrlText`: la URL la da el usuario del
 * tenant y el servidor la descarga por él, así que no debe poder apuntar a
 * IPs privadas/loopback/link-local (metadata de nube, servicios internos).
 * Se revalida en cada salto de redirect, no solo en la URL inicial.
 */
const PRIVATE_IPV4_RANGES: [number, number][] = [
  [ipToInt("0.0.0.0"), ipToInt("0.255.255.255")],
  [ipToInt("10.0.0.0"), ipToInt("10.255.255.255")],
  [ipToInt("100.64.0.0"), ipToInt("100.127.255.255")], // CGNAT
  [ipToInt("127.0.0.0"), ipToInt("127.255.255.255")], // loopback
  [ipToInt("169.254.0.0"), ipToInt("169.254.255.255")], // link-local / cloud metadata
  [ipToInt("172.16.0.0"), ipToInt("172.31.255.255")],
  [ipToInt("192.0.0.0"), ipToInt("192.0.0.255")],
  [ipToInt("192.168.0.0"), ipToInt("192.168.255.255")],
  [ipToInt("100.64.0.0"), ipToInt("100.127.255.255")], // CGNAT (redes internas de nube)
  [ipToInt("198.18.0.0"), ipToInt("198.19.255.255")],
  [ipToInt("224.0.0.0"), ipToInt("255.255.255.255")], // multicast/reserved
];

function ipToInt(ip: string): number {
  return ip.split(".").reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

function isPrivateIpv4(ip: string): boolean {
  const n = ipToInt(ip);
  return PRIVATE_IPV4_RANGES.some(([lo, hi]) => n >= lo && n <= hi);
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  return (
    normalized === "::1" || // loopback
    normalized === "::" ||
    normalized.startsWith("fe80:") || // link-local
    normalized.startsWith("fc") || // unique local fc00::/7
    normalized.startsWith("fd") ||
    normalized.startsWith("::ffff:") // IPv4-mapped, check the embedded v4 too
  );
}

export async function assertPublicHost(hostname: string): Promise<void> {
  const version = isIP(hostname);
  if (version === 4 && isPrivateIpv4(hostname)) {
    throw new ExtractError("No se permiten URLs a direcciones IP privadas o internas");
  }
  if (version === 6 && isPrivateIpv6(hostname)) {
    throw new ExtractError("No se permiten URLs a direcciones IP privadas o internas");
  }
  if (version) return;

  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new ExtractError("No se permiten URLs a hosts locales");
  }

  let addresses: { address: string; family: number }[];
  try {
    addresses = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new ExtractError("No se pudo resolver el dominio");
  }
  for (const { address, family } of addresses) {
    if (family === 4 && isPrivateIpv4(address)) {
      throw new ExtractError("La URL resuelve a una dirección IP privada o interna");
    }
    if (family === 6 && isPrivateIpv6(address)) {
      throw new ExtractError("La URL resuelve a una dirección IP privada o interna");
    }
  }
}

async function assertSafeUrl(url: URL): Promise<void> {
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new ExtractError("Solo se permiten URLs http/https");
  }
  await assertPublicHost(url.hostname);
}

// pdfjs-dist no publica tipos para este subpath (es un entry point de
// ejecución para Node, no de API pública) — el import en sí es real, solo
// TypeScript no puede resolverlo. Aislado en su propia función para que el
// `@ts-expect-error` quede pegado exactamente a la línea que lo necesita.
async function importPdfWorker() {
  // @ts-expect-error ver comentario de arriba.
  return import("pdfjs-dist/legacy/build/pdf.worker.mjs");
}

/**
 * Abre un PDF con pdf-parse (con los arreglos de canvas/worker para Node y para el build standalone). Quien lo llama
 * debe hacer `await parser.destroy()`. Lanza lo que lance pdfjs (PDF corrupto o con contraseña).
 */
export async function openPdfParser(data: Buffer) {
  // Import perezoso: `pdf-parse` arrastra `pdfjs-dist`, que en su import
  // intenta cargar `@napi-rs/canvas` para polyfills de DOMMatrix/ImageData —
  // si el binario nativo no está disponible en la imagen (como en prod),
  // esa carga truena con "ReferenceError: DOMMatrix is not defined". Antes
  // esto era un import estático arriba del archivo: cualquier ruta que
  // tocara este módulo para lo que fuera (incluida `extractUrlText`, sin
  // relación con PDFs) se caía entera con 500 al evaluar el chunk. Aislado
  // aquí, solo revienta al de verdad subir un PDF.
  //
  // El import de `@napi-rs/canvas` de abajo, aunque no se use su resultado,
  // es indispensable: pdfjs-dist lo carga con
  // `createRequire(import.meta.url)("@napi-rs/canvas")`, una forma indirecta
  // que el trazador de salida standalone de Next (`@vercel/nft`) no sigue —
  // sin un import/require ESTÁTICO Y LITERAL en algún lado, el paquete (con
  // su binario nativo) nunca se copia al recorte de producción, aunque esté
  // perfectamente resuelto en el lockfile. Este import de acá SÍ lo ve el
  // trazador (es literal), y basta con que exista en el árbol para que
  // arrastre el paquete completo al build — no hace falta usarlo.
  await import("@napi-rs/canvas").catch(() => {});
  // Mismo problema, segundo archivo: pdfjs-dist arma la ruta a su propio
  // worker (legacy/build/pdf.worker.mjs, hermano de pdf.mjs) leyendo
  // `GlobalWorkerOptions.workerSrc` (relativo, "./pdf.worker.mjs") y haciendo
  // `import(esaRuta)` — otra indirección invisible para el trazador de
  // standalone, así que el archivo tampoco llegaba a producción ("Setting up
  // fake worker failed: Cannot find module '.../pdf.worker.mjs'"). En vez de
  // depender de que el trazador copie el .pnpm store completo (frágil con
  // symlinks e hipotéticas actualizaciones de versión), se evita el problema
  // de raíz: pdfjs-dist expone un atajo para Node — si `globalThis.pdfjsWorker`
  // ya trae el `WorkerMessageHandler`, ni siquiera intenta la importación
  // dinámica. Este import de acá SÍ es literal, así que el trazador lo copia
  // solo, sin depender del glob de next.config.ts.
  if (!(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker) {
    (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = await importPdfWorker();
  }
  const { PDFParse } = await import("pdf-parse");
  return new PDFParse({ data });
}

export async function extractPdfText(data: Buffer): Promise<string> {
  const parser = await openPdfParser(data);
  try {
    const result = await parser.getText();
    const text = result.text?.trim();
    if (!text) throw new ExtractError("No se encontró texto en el PDF (¿es una imagen escaneada?)");
    return truncate(text);
  } finally {
    await parser.destroy();
  }
}

/**
 * Fetch + extracción de texto de una página estática (sin JS). Basta para la
 * mayoría de sitios de negocio (horarios, políticas, catálogos); páginas que
 * renderizan su contenido por JS no están cubiertas en esta v1.
 */
const MAX_REDIRECTS = 5;

export async function extractUrlText(url: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ExtractError("URL inválida");
  }

  // Se revalida en cada salto (no solo la URL inicial) porque un host público
  // puede redirigir a una IP privada — `redirect: "follow"` de fetch no nos
  // deja inspeccionar los saltos intermedios.
  let res: Response | undefined;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertSafeUrl(parsed);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      res = await fetch(parsed, {
        signal: controller.signal,
        headers: { "user-agent": "Mozilla/5.0 (compatible; CrmKB/1.0)" },
        redirect: "manual",
      });
    } catch {
      throw new ExtractError("No se pudo descargar la página (tiempo agotado o inaccesible)");
    } finally {
      clearTimeout(timeout);
    }

    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      if (hop === MAX_REDIRECTS) throw new ExtractError("Demasiadas redirecciones");
      const location = res.headers.get("location")!;
      try {
        parsed = new URL(location, parsed);
      } catch {
        throw new ExtractError("Redirección inválida");
      }
      continue;
    }
    break;
  }
  if (!res) throw new ExtractError("No se pudo descargar la página");
  if (!res.ok) throw new ExtractError(`La página respondió ${res.status}`);
  const contentType = res.headers.get("content-type") ?? "";
  if (!contentType.includes("text/html") && !contentType.includes("application/xhtml")) {
    throw new ExtractError("La URL no devolvió una página HTML");
  }

  const html = await res.text();
  const $ = cheerio.load(html);
  $("script, style, noscript, nav, footer, svg, form").remove();
  const title = $("title").first().text().trim();
  const body = $("body").text().replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  const text = [title, body].filter(Boolean).join("\n\n");
  if (!text) throw new ExtractError("No se encontró texto legible en la página");
  return truncate(text);
}
