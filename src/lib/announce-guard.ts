/**
 * «Te presento un par de opciones:» y no llega ninguna.
 *
 * El modelo a veces ANUNCIA contenido (opciones, casas, autos, viajes, horarios…) pero no lo manda: ni en burbujas extra
 * (`followUps`) ni con las fichas del catálogo (`mediaRefs`). El cliente se queda esperando y tiene que escribir
 * «¿disculpa?» para recibirlo. El pipeline detecta el anuncio vacío con esto y le pide una vez al modelo que incluya
 * lo que anunció; si no lo hace, el anuncio se quita para no prometer lo que no llega.
 *
 * Módulo puro (sin BD ni modelo).
 */

const THINGS =
  "opci[oó]n|opciones|alternativas|propuestas|casas|propiedades|inmuebles|departamentos|autos|carros|veh[ií]culos|camionetas|pickups|" +
  "viajes|paquetes|destinos|cursos|servicios|productos|art[ií]culos|modelos|planes|tratamientos|horarios|precios|tarifas|recomendaciones|" +
  "platillos|platos|men[uú]s|flores|arreglos|ramos|eventos|membres[ií]as|suscripciones|habitaciones|hoteles|cr[eé]ditos|seguros|" +
  "cotizaciones|presupuestos|talleres|lugares|sucursales|promociones|ofertas|combos|kits|fechas|citas";

const ANNOUNCE = new RegExp(
  // «te presento / muestro / comparto / paso / dejo / mando / ofrezco / recomiendo … (un par de) opciones»
  `\\b(te|les?)\\s+(presento|muestro|comparto|dejo|mando|env[ií]o|ofrezco|ense[ñn]o)\\b[^.?!\\n]*\\b(${THINGS})\\b` +
    // «aquí tienes / aquí te dejo / aquí van / estas son … opciones»
    `|\\baqu[ií]\\s+(tienes|tiene|te\\s+dejo|te\\s+muestro|te\\s+presento|van|est[aá]n|hay)\\b[^.?!\\n]*\\b(${THINGS})\\b` +
    `|\\b(estas|estos|esas|esos)\\s+(son|te\\s+recomiendo)\\b[^.?!\\n]*\\b(${THINGS})\\b`,
  "i"
);

/**
 * Una referencia a algo que no se mostró: «¿te gustaría probar alguna de ellas?», «¿quieres saber más de alguno de
 * estos?». Sin fichas ni opciones en el mismo mensaje, el cliente no sabe de qué se habla.
 */
const DANGLING = new RegExp(
  [
    // «¿cuál te interesa / te gusta?»
    String.raw`\b(cu[aá]l|cu[aá]les)\s+(te|les?)\s+(interesa|interesan|gusta|gustan|late|llama)`,
    // «¿alguno de ellos / de estos?»
    String.raw`\b(alguno|alguna|algunos|algunas|cualquiera|cu[aá]l|cu[aá]les)\s+(de\s+)?(ellos|ellas|estos|estas|esos|esas)\b`,
    String.raw`\b(alguno|alguna)\s+de\s+(estas?|estos?|esas?|esos?)\s+(opciones|camionetas|autos|carros|casas|paquetes|cursos|servicios|modelos)\b`,
    // «¿qué opinas / qué te parecen / te gustan … estas opciones?»: pide opinión sobre algo que no se mandó
    String.raw`\b(opinas|opinan|piensas|piensan|parece|parecen|gustan?|interesan?|convencen?|llaman?|late)\b[^.?!\n]{0,25}\b(de\s+|sobre\s+)?(estas?|estos?|esas?|esos?)\s+(${THINGS})\b`,
    // Con un verbo de opinión, un demostrativo PLURAL («estas / estos») ya habla de un conjunto que no se mandó, sea del
    // giro que sea («estos platillos», «estos arreglos», «estas membresías»): no hace falta listar cada sustantivo.
    String.raw`\b(opinas|opinan|piensas|piensan|parecen|gustan|interesan|convencen)\b[^.?!\n]{0,25}\b(estas|estos|esas|esos)\s+(?:(?:dos|tres|cuatro|cinco|\d+)\s+)?\p{L}{4,}`,
    String.raw`\bqu[eé]\s+(opinas|opinan|piensas|piensan)\s+(de|sobre)\s+(ellos|ellas|estos|estas|esos|esas)\b`,
    String.raw`\bqu[eé]\s+tal\s+(estas?|estos?|esas?|esos?)\s+(${THINGS})\b`,
  ].join("|"),
  "iu"
);

/** ¿El texto promete que viene algo (opciones, lista…) justo después? */
export function announcesContent(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  if (DANGLING.test(t)) return true;
  // Una PREGUNTA no anuncia nada: «¿Te muestro opciones?» espera respuesta.
  const statements = t
    .split(/(?<=[.!…])\s+|\n+/)
    .filter((s) => !/[¿?]/.test(s))
    .join(" ");
  if (/:\s*$/.test(t)) return true;
  return ANNOUNCE.test(statements);
}

/** El texto sin las frases que anuncian lo que no llegó (null si no queda nada). */
export function dropAnnouncement(text: string): string | null {
  const parts = text
    .split(/(?<=[.!…])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .filter((s) => !DANGLING.test(s))
    .filter((s) => /[¿?]/.test(s) || !(ANNOUNCE.test(s) || /:\s*$/.test(s)));
  const out = parts.join(" ").trim();
  return out || null;
}

/** Lo que se le pide al modelo en el reintento. */
export const ANNOUNCE_RETRY_NOTE =
  'Tu respuesta anuncia opciones ("te presento…", "aquí tienes…") pero NO las incluye: el cliente no recibe nada. ' +
  'En este mismo turno incluye lo que anunciaste: cita en "mediaRefs" los [id:…] de los artículos del catálogo que ofreces, ' +
  'o escribe cada opción en "followUps". Si no tienes nada que mostrar, no lo anuncies: pregunta lo que necesites. Mismo formato JSON.';

/** Respaldo cuando ni el reintento trajo contenido y no quedó texto que mandar. */
export const ANNOUNCE_FALLBACK_TEXT =
  "¿Qué es lo más importante para ti al elegir? Con eso te muestro lo que mejor te queda. 😊";

/** ¿El texto se refiere a algo que no se mostró («¿cuál de estas opciones te interesa?»)? */
export function refersToUnshown(text: string): boolean {
  return DANGLING.test(text);
}

/** «Ese curso no lo tenemos», «no contamos con…»: una negativa sobre lo que el cliente pidió. */
const REFUSAL =
  /\b(no\s+(lo|la|los|las)\s+tenemos|no\s+contamos\s+con|no\s+manejamos|no\s+ofrecemos|no\s+tenemos\s+(ese|esa|esos|esas|un|una|el|la|los|las)\b)/i;

/** ¿El texto niega algo («no lo tenemos») sin ofrecer ninguna alternativa en la misma respuesta? */
export function isBareRefusal(text: string, namesAlternative: boolean): boolean {
  return REFUSAL.test(text) && !namesAlternative;
}

/** Lo que se le pide al modelo cuando negó algo y no ofreció alternativas. */
export const REFUSAL_RETRY_NOTE =
  'Dijiste que no lo tenemos pero no ofreciste nada: el cliente se queda sin camino. En este mismo turno ofrece, por NOMBRE EXACTO ' +
  'del catálogo, los 2 artículos más cercanos a lo que pidió y cita sus [id:…] en "mediaRefs". No digas que cubren lo que pidió: ' +
  'ofrécelos solo como lo más cercano. Mismo formato JSON.';
