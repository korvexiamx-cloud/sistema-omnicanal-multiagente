/**
 * Búsqueda por código en las fuentes (PDF, CSV, páginas web, NocoDB cargado): en vez de meter cada documento completo al
 * prompt, se parten en fragmentos al cargarlos y, en cada turno, el código trae solo los más relevantes a lo que
 * pregunta el cliente. Aquí vive la parte PURA y probada: normalizar, sacar palabras clave, armar la consulta de
 * Postgres y trocear. Lo que toca la base está en `server/kb/chunks.ts`.
 */

/** Minúsculas y sin acentos: es como se guarda el texto indexado y como se arma la consulta, para que «limpieza» y
 *  «Limpiéza» coincidan. (La ñ también pierde su tilde: «año» → «ano», igual en el índice y en la consulta.) */
export function normalizeSearchText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Palabras que no ayudan a encontrar nada: relleno de chat y palabras vacías del español. */
const STOPWORDS = new Set(
  [
    // vacías del español
    "de", "la", "el", "en", "y", "a", "los", "las", "un", "una", "unos", "unas", "por", "con", "para", "que", "es", "se",
    "no", "al", "lo", "del", "su", "sus", "me", "mi", "mis", "te", "tu", "tus", "si", "ya", "o", "u", "e", "ni", "pero",
    "mas", "muy", "hay", "son", "ser", "fue", "era", "esta", "este", "esto", "estos", "estas", "ese", "esa", "eso", "esos",
    "esas", "como", "cual", "cuales", "donde", "cuando", "quien", "quienes", "cuanto", "cuanta", "cuantos", "cuantas",
    "porque", "sobre", "entre", "hasta", "desde", "tiene", "tienen", "tengo", "tenemos", "puede", "pueden", "puedo",
    "quiero", "quisiera", "queria", "necesito", "busco", "dime", "digame", "saber", "ayuda", "ayudar", "favor", "tambien",
    // intención genérica: están en casi todas las filas de una lista de precios y ahogarían lo que se busca de verdad
    "precio", "precios", "costo", "costos", "cuesta", "cuestan", "cobran", "cobras", "valor", "interesa", "interesan",
    "interesado", "interesada", "informacion", "info", "duda", "dudas", "pregunta", "consulta",
    // saludos y cortesía
    "hola", "buenas", "buenos", "dias", "tardes", "noches", "gracias", "ok", "okay", "claro", "listo", "perfecto", "adios",
    "saludos", "disculpa", "perdon",
  ].map(normalizeSearchText)
);

/** Tope de texto de UNA fuente cuando se mete completa al prompt (los caminos que no buscan por fragmentos). */
export const MAX_INLINE_DOC_CHARS = 20_000;

/** Hasta cuántas palabras clave se usan en una consulta (más no mejora y alarga la consulta). */
const MAX_KEYWORDS = 12;

/**
 * Palabras clave de un mensaje del cliente: sin acentos, sin relleno, sin repetidas y en el orden en que aparecen. Un
 * número solo cuenta si tiene 2 o más cifras (artículos, folios, años); las palabras, si tienen 3 letras o más.
 */
export function searchKeywords(text: string, max = MAX_KEYWORDS): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of normalizeSearchText(text).split(/[^a-z0-9]+/)) {
    if (!raw || STOPWORDS.has(raw)) continue;
    const isNumber = /^[0-9]+$/.test(raw);
    if (isNumber ? raw.length < 2 : raw.length < 3) continue;
    if (seen.has(raw)) continue;
    seen.add(raw);
    out.push(raw);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Palabras clave para buscar, de los mensajes recientes del cliente (el último primero). Si el último ya trae al
 * menos 2, bastan: son lo que preguntó ahora. Si trae menos («¿y cuánto cuesta?»), es un seguimiento y se completa con
 * lo que dijo antes. Nunca se usan las respuestas del propio agente: su prosa diluiría lo que de verdad se busca.
 */
export function keywordsForTurn(lastMessage: string, previousMessages: readonly string[] = []): string[] {
  const last = searchKeywords(lastMessage);
  if (last.length >= 2) return last;
  const merged = [...last];
  for (const prev of [...previousMessages].reverse()) {
    for (const k of searchKeywords(prev)) {
      if (!merged.includes(k)) merged.push(k);
    }
    if (merged.length >= 4) break;
  }
  return merged.slice(0, MAX_KEYWORDS);
}

/**
 * Consulta de Postgres (`to_tsquery`) con las palabras unidas por «o»: encuentra fragmentos con CUALQUIERA y la
 * relevancia (`ts_rank_cd`) pone arriba los que tienen más. Solo deja letras y números: ningún texto del cliente puede
 * meter operadores de la consulta. `null` si no queda ninguna palabra.
 */
export function buildTsQuery(keywords: readonly string[]): string | null {
  const safe = keywords.map((k) => k.replace(/[^a-z0-9]/g, "")).filter(Boolean);
  return safe.length > 0 ? safe.join(" | ") : null;
}

type ChunkOptions = {
  /** Tamaño al que se intenta llegar al juntar líneas. */
  target?: number;
  /** Tamaño máximo de un fragmento (una línea más larga se parte). */
  max?: number;
  /** Una línea corta del final de un fragmento se repite al inicio del siguiente, para no cortar una idea a la mitad. */
  overlapChars?: number;
  /** Tope de fragmentos por documento. */
  maxChunks?: number;
};

const DEFAULT_CHUNK: Required<ChunkOptions> = { target: 900, max: 1400, overlapChars: 140, maxChunks: 6000 };

/** Parte una línea muy larga en pedazos de hasta `max`, cortando en un punto, un espacio o, si no hay, a la fuerza. */
function splitLongLine(line: string, max: number): string[] {
  const parts: string[] = [];
  let rest = line;
  while (rest.length > max) {
    const window = rest.slice(0, max);
    let cut = Math.max(window.lastIndexOf(". "), window.lastIndexOf("; "), window.lastIndexOf(" | "));
    if (cut < max * 0.5) cut = window.lastIndexOf(" ");
    if (cut < max * 0.3) cut = max;
    parts.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) parts.push(rest);
  return parts.filter(Boolean);
}

/**
 * Trocea un texto en fragmentos de ~`target` caracteres, juntando líneas completas (una fila de CSV o de NocoDB nunca
 * se parte por la mitad, salvo que sola pase de `max`). El texto de un PDF o una página, que viene en líneas cortas,
 * se junta en párrafos con un poco de traslape.
 */
export function chunkText(text: string, options: ChunkOptions = {}): string[] {
  const { target, max, overlapChars, maxChunks } = { ...DEFAULT_CHUNK, ...options };
  const units = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .flatMap((l) => (l.length > max ? splitLongLine(l, max) : [l]));

  const chunks: string[] = [];
  let current: string[] = [];
  let size = 0;
  const flush = () => {
    if (current.length === 0) return;
    chunks.push(current.join("\n"));
    const last = current[current.length - 1]!;
    // Solo se traslapa una línea corta (prosa); una fila larga de una tabla no se repite.
    current = last.length <= overlapChars ? [last] : [];
    size = current.reduce((n, l) => n + l.length + 1, 0);
  };

  for (const unit of units) {
    if (size + unit.length + 1 > target && current.length > 0 && size > overlapChars + 1) flush();
    current.push(unit);
    size += unit.length + 1;
    if (chunks.length >= maxChunks) break;
  }
  // El resto, salvo que sea solo el traslape que ya está al final del fragmento anterior.
  const onlyOverlap = current.length === 1 && chunks.length > 0 && chunks[chunks.length - 1]!.endsWith(current[0]!);
  if (current.length > 0 && !onlyOverlap && chunks.length < maxChunks) chunks.push(current.join("\n"));
  return chunks;
}
