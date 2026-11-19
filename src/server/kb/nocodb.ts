import { MAX_DOC_CHARS } from "@/server/kb/extract";

/**
 * 019 — Conector NocoDB (opcional, bandera `NOCODB`). API v2 de NocoDB:
 * https://data.<host>/api/v2/tables/{tableId}/records — auth por header
 * `xc-token`. Se trae la tabla completa (hasta un límite razonable de filas)
 * y se renderiza a texto plano, igual que un bloque libre.
 */

export class NocodbError extends Error {}

type NocodbListResponse = {
  list: Record<string, unknown>[];
  pageInfo?: { totalRows?: number; isLastPage?: boolean };
};

function recordsUrl(baseUrl: string, tableId: string, viewId: string | null | undefined, offset: number, limit: number) {
  const url = new URL(`/api/v2/tables/${encodeURIComponent(tableId)}/records`, baseUrl);
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("offset", String(offset));
  if (viewId) url.searchParams.set("viewId", viewId);
  return url;
}

async function fetchPage(
  baseUrl: string,
  tableId: string,
  viewId: string | null | undefined,
  apiToken: string,
  offset: number,
  limit: number
): Promise<NocodbListResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  let res: Response;
  try {
    res = await fetch(recordsUrl(baseUrl, tableId, viewId, offset, limit), {
      headers: { "xc-token": apiToken, accept: "application/json" },
      signal: controller.signal,
    });
  } catch {
    throw new NocodbError("No se pudo conectar con NocoDB (host inaccesible o tiempo agotado)");
  } finally {
    clearTimeout(timeout);
  }
  if (res.status === 401 || res.status === 403) {
    throw new NocodbError("Token o tabla sin permiso (revisa el API token y el Table ID)");
  }
  if (res.status === 404) {
    throw new NocodbError("Tabla no encontrada (revisa el Table ID)");
  }
  if (!res.ok) {
    throw new NocodbError(`NocoDB respondió ${res.status}`);
  }
  const json = (await res.json()) as NocodbListResponse;
  if (!Array.isArray(json.list)) throw new NocodbError("Respuesta de NocoDB con formato inesperado");
  return json;
}

/** Máximo de filas traídas por sincronización. Se trocean para buscar; las tablas más grandes se conectan en modo «consulta en vivo». */
const MAX_ROWS = 2000;
const PAGE_SIZE = 100;

function renderRows(rows: Record<string, unknown>[]): string {
  return rows
    .map((row) => {
      const fields = Object.entries(row)
        .filter(([key]) => !key.startsWith("_") && key !== "Id" && key !== "ncRecordId")
        .map(([key, value]) => `${key}: ${value == null ? "" : String(value)}`)
        .join(" | ");
      return `- ${fields}`;
    })
    .join("\n");
}

/** Trae la tabla y la renderiza a texto plano, truncado igual que PDF/URL. */
export async function syncNocodbTable(config: {
  baseUrl: string;
  tableId: string;
  viewId?: string | null;
  apiToken: string;
}): Promise<{ content: string; rowCount: number }> {
  const rows: Record<string, unknown>[] = [];
  let offset = 0;
  for (;;) {
    const page = await fetchPage(config.baseUrl, config.tableId, config.viewId, config.apiToken, offset, PAGE_SIZE);
    rows.push(...page.list);
    offset += page.list.length;
    const done = page.pageInfo?.isLastPage !== false || page.list.length === 0 || rows.length >= MAX_ROWS;
    if (done) break;
  }
  if (rows.length === 0) {
    return { content: "(tabla NocoDB sin filas)", rowCount: 0 };
  }
  let text = renderRows(rows.slice(0, MAX_ROWS));
  if (text.length > MAX_DOC_CHARS) {
    text = `${text.slice(0, MAX_DOC_CHARS)}\n\n[…contenido truncado]`;
  }
  return { content: text, rowCount: rows.length };
}

/**
 * 020 — búsqueda en vivo para tablas grandes (`searchOnly`, p. ej. miles de
 * artículos de leyes fiscales): en vez de precargar filas al KB estático, se
 * consulta NocoDB EN CADA TURNO filtrando por el texto del mensaje del
 * cliente, y solo esas pocas filas encontradas se agregan al prompt.
 *
 * Column-agnóstico a propósito (reusable por cualquier tabla grande de
 * cualquier negocio, no solo la fiscal): se descubren las columnas de texto
 * con una fila de muestra (misma llamada `fetchPage` de siempre) y se arma un
 * `where` que las busca todas con `like`, sin asumir nombres de columna.
 */

const SYSTEM_FIELDS = new Set(["Id", "ncRecordId", "CreatedAt", "UpdatedAt"]);

/**
 * Caché en memoria de lo que se repite entre turnos. Antes CADA turno hacía una consulta extra solo para descubrir las
 * columnas de texto (una fila de muestra) y volvía a pedir lo mismo si el cliente repetía la pregunta. Las columnas casi
 * nunca cambian (10 min) y los resultados valen poco tiempo (1 min: lo justo para un seguimiento inmediato). Con tope
 * de tamaño para que un proceso largo no crezca sin límite. La llave incluye el host, la tabla y la vista, pero NUNCA el
 * token: dos negocios que apunten a la misma tabla con otro token no deben compartir resultados.
 */
const COLUMNS_TTL_MS = 10 * 60_000;
const RESULTS_TTL_MS = 60_000;
const CACHE_MAX_ENTRIES = 300;

type Cached<T> = { value: T; at: number };

export class TtlCache<T> {
  private map = new Map<string, Cached<T>>();
  constructor(
    private ttlMs: number,
    private maxEntries: number = CACHE_MAX_ENTRIES
  ) {}
  get(key: string, now = Date.now()): T | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (now - hit.at > this.ttlMs) {
      this.map.delete(key);
      return undefined;
    }
    return hit.value;
  }
  set(key: string, value: T, now = Date.now()): void {
    if (this.map.size >= this.maxEntries && !this.map.has(key)) {
      // Sale el más viejo (el primero que se insertó).
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    this.map.set(key, { value, at: now });
  }
  clear(): void {
    this.map.clear();
  }
}

const columnsCache = new TtlCache<string[]>(COLUMNS_TTL_MS);
const resultsCache = new TtlCache<{ rows: Record<string, unknown>[]; columns: string[] }>(RESULTS_TTL_MS);

async function discoverTextColumns(
  baseUrl: string,
  tableId: string,
  viewId: string | null | undefined,
  apiToken: string
): Promise<string[]> {
  const cacheKey = `${baseUrl}|${tableId}|${viewId ?? ""}`;
  const cached = columnsCache.get(cacheKey);
  if (cached) return cached;
  const page = await fetchPage(baseUrl, tableId, viewId, apiToken, 0, 1);
  const sample = page.list[0];
  if (!sample) return [];
  const columns = Object.entries(sample)
    .filter(([key, value]) => !key.startsWith("_") && !SYSTEM_FIELDS.has(key) && typeof value === "string")
    .map(([key]) => key);
  // Solo se recuerda un resultado con columnas: una tabla vacía hoy puede tener datos mañana.
  if (columns.length > 0) columnsCache.set(cacheKey, columns);
  return columns;
}

/** Escapa paréntesis y comas: sintaxis `where` de NocoDB las usa como delimitadores. */
function escapeNocodbLikeValue(value: string): string {
  return value.replace(/[(),]/g, " ").trim();
}

/**
 * Extrae de un mensaje de cliente los términos que vale la pena buscar en
 * CUALQUIER tabla NocoDB grande (artículos de ley, catálogo de productos,
 * códigos de póliza, tickets, lo que sea) — deliberadamente genérico, sin
 * asumir el dominio de negocio:
 * - identificadores alfanuméricos (números sueltos o con sufijo/prefijo de
 *   letras: "1o", "5o-A", "14 bis", "SKU-123", "F-29") como candidatos a
 *   clave/folio/artículo/código;
 * - palabras de 4+ letras que no sean de uso común, como candidato a
 *   nombre/tema/categoría (p. ej. "IVA", "renta", "reembolso", "garantía").
 * No pretende ser un parser perfecto — el objetivo es acotar de miles de
 * filas a un puñado que el modelo pueda leer y citar.
 */
type SearchTerms = { ids: string[]; keywords: string[] };

export function extractSearchTerms(message: string): SearchTerms {
  const ids = new Set<string>();
  const idRe = /\b([a-z]{0,4}-?[0-9]{1,6}\s*(?:o\.?|°)?(?:[\s.-]?(?:bis|ter|quater|[a-z]))?)\b/gi;
  for (const m of message.matchAll(idRe)) {
    const raw = m[1]?.trim();
    if (raw && /[0-9]/.test(raw)) ids.add(raw.replace(/\s+/g, " "));
  }
  const STOPWORDS = new Set([
    "para","como","donde","cuando","porque","tiene","tengo","quiero","hola","favor",
    "sobre","dice","este","esta","estos","estas","segun","según","puede","pueden",
    "quisiera","necesito","gracias","saber","ayuda","buenas","buenos","tardes","noches",
    // términos genéricos que aparecen en casi cualquier fila de una tabla de
    // referencia (p. ej. "artículo" está en el 100% de las filas de una tabla
    // de leyes) — si se buscaran junto al resto por OR, ahogarían la
    // precisión del identificador real; se descartan como keyword de
    // búsqueda (el identificador numérico ya los cubre).
    "articulo","artículo","articulos","artículos","revisar","nuevo","favor","dime","cual","cuál",
  ]);
  const keywords = new Set<string>();
  const wordRe = /\b[a-záéíóúñ]{4,}\b/gi;
  for (const m of message.matchAll(wordRe)) {
    const w = m[0].toLowerCase();
    if (!STOPWORDS.has(w)) keywords.add(m[0]);
  }
  return { ids: Array.from(ids).slice(0, 6), keywords: Array.from(keywords).slice(0, 6) };
}

function normalizeForRank(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/**
 * Puntúa qué tan bien encaja una fila con los identificadores buscados: una
 * coincidencia exacta o "de palabra completa" (p. ej. "5o" como token propio,
 * no como parte de "15o" o "25o") vale mucho más que una simple substring —
 * así, con miles de filas, las primeras `limit` que trae NocoDB (que pueden
 * ser puro orden de tabla) se reordenan para que las relevantes queden
 * arriba antes de recortar al puñado que se le manda al modelo.
 */
function scoreRow(row: Record<string, unknown>, ids: string[]): number {
  if (ids.length === 0) return 0;
  let score = 0;
  for (const [, value] of Object.entries(row)) {
    if (typeof value !== "string" || !value) continue;
    const norm = normalizeForRank(value);
    for (const id of ids) {
      const idNorm = normalizeForRank(id);
      if (!idNorm) continue;
      if (norm === idNorm) score += 100;
      else if (flexibleIdRegex(idNorm).test(norm)) score += 50;
      else if (norm.includes(idNorm)) score += 1;
    }
  }
  return score;
}

/**
 * Un identificador como "2o-A" puede estar guardado como "2o.-A" (punto
 * ANTES del guion, convención legal mexicana) — la puntuación exacta entre
 * el número y el sufijo de letra varía según cómo lo escriba el cliente vs.
 * cómo esté cargada la tabla. Esta regex tolera cualquier combinación de
 * espacio/punto/guion (o ninguno) entre los segmentos alfanuméricos del
 * identificador, con límites de palabra al inicio y al final.
 */
function flexibleIdRegex(idNorm: string): RegExp {
  const parts = idNorm.split(/[\s.-]+/).filter(Boolean).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = parts.join("[\\s.-]*");
  return new RegExp(`(^|[^a-z0-9])${pattern}([^a-z0-9]|$)`);
}

/**
 * Arma el valor del comodín `like` para NocoDB tolerando esa misma variación
 * de puntuación: en vez de exigir el separador literal ("-", ".", espacio),
 * lo reemplaza por el comodín "%" — así "2o-A" también encuentra "2o.-A" en
 * la tabla real, sin asumir una convención de puntuación fija.
 */
function toFuzzyLikeValue(term: string): string {
  const parts = term
    .split(/[\s.-]+/)
    .filter(Boolean)
    .map((p) => encodeURIComponent(escapeNocodbLikeValue(p)))
    .filter(Boolean);
  return parts.join("%25");
}

export async function searchNocodbRows(
  config: { baseUrl: string; tableId: string; viewId?: string | null; apiToken: string },
  terms: SearchTerms,
  resultLimit = 6
): Promise<{ rows: Record<string, unknown>[]; columns: string[] }> {
  // Los identificadores (números de artículo, folios, SKUs…) son mucho más
  // precisos que las palabras sueltas — si hay identificadores, la búsqueda
  // se hace SOLO con ellos (las palabras genéricas diluirían el resultado
  // entre miles de filas que las contienen). Las palabras solo se usan si no
  // hay ningún identificador que buscar.
  const searchTerms = terms.ids.length > 0 ? terms.ids : terms.keywords;
  if (searchTerms.length === 0) return { rows: [], columns: [] };
  const resultsKey = `${config.baseUrl}|${config.tableId}|${config.viewId ?? ""}|${resultLimit}|${searchTerms
    .map((t) => normalizeForRank(t))
    .join(",")}`;
  const cachedResult = resultsCache.get(resultsKey);
  if (cachedResult) return cachedResult;
  const columns = await discoverTextColumns(config.baseUrl, config.tableId, config.viewId, config.apiToken);
  if (columns.length === 0) return { rows: [], columns: [] };
  const clauses: string[] = [];
  for (const term of searchTerms) {
    // `toFuzzyLikeValue` reemplaza espacio/punto/guion internos por el
    // comodín de NocoDB para tolerar variaciones de puntuación (p. ej. "2o-A"
    // escrito por el cliente también encuentra "2o.-A" guardado en la
    // tabla); si el término no tiene separadores, se comporta igual que
    // antes (substring simple).
    const fuzzy = toFuzzyLikeValue(term);
    if (!fuzzy) continue;
    for (const col of columns) {
      clauses.push(`(${col},like,%25${fuzzy}%25)`);
    }
  }
  if (clauses.length === 0) return { rows: [], columns };
  // NocoDB permite anidar hasta cierto punto; nos quedamos con las primeras
  // ~40 cláusulas para no exceder el largo razonable de una URL de query.
  const where = clauses.slice(0, 40).join("~or");
  /**
   * OJO: `where` NO puede pasar por `URLSearchParams`/`url.searchParams.set`.
   * Esa API percent-codifica paréntesis, comas y el "%25" que ya armamos a
   * mano (que representa un '%' literal paral operador `like` de NocoDB),
   * dejando algo como "%2525" que NocoDB ya no reconoce como comodín — la
   * búsqueda "funciona" (200 OK) pero nunca encuentra nada. Se arma la query
   * string a mano para que `(`, `)`, `,`, `~` y `%25` lleguen literales.
   */
  const base = `${config.baseUrl.replace(/\/$/, "")}/api/v2/tables/${encodeURIComponent(config.tableId)}/records`;
  // Se piden más filas de las que finalmente se usan (`fetchLimit` >
  // `resultLimit`): con miles de filas, un `like` amplio puede traer muchas
  // coincidencias irrelevantes antes que la exacta si se corta muy pronto —
  // se trae un lote más grande y se reordena por relevancia (`scoreRow`)
  // antes de quedarse solo con las mejores `resultLimit`.
  const fetchLimit = Math.max(resultLimit * 5, 30);
  const qs = [`limit=${fetchLimit}`, `where=${where}`, config.viewId ? `viewId=${encodeURIComponent(config.viewId)}` : null]
    .filter(Boolean)
    .join("&");
  const url = `${base}?${qs}`;
  const controller = new AbortController();
  // La respuesta al cliente espera esta consulta: un NocoDB lento no puede frenarla más que esto.
  const timeout = setTimeout(() => controller.abort(), 6_000);
  try {
    const res = await fetch(url, {
      headers: { "xc-token": config.apiToken, accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) return { rows: [], columns };
    const json = (await res.json()) as NocodbListResponse;
    const rows = Array.isArray(json.list) ? json.list : [];
    const ranked =
      terms.ids.length > 0
        ? rows
            .map((row) => ({ row, score: scoreRow(row, terms.ids) }))
            .sort((a, b) => b.score - a.score)
            .map((r) => r.row)
        : rows;
    const result = { rows: ranked.slice(0, resultLimit), columns };
    resultsCache.set(resultsKey, result);
    return result;
  } catch {
    // Un hipo de NocoDB nunca debe tumbar el turno: se sigue sin resultados.
    return { rows: [], columns };
  } finally {
    clearTimeout(timeout);
  }
}

/** Renderiza filas encontradas por búsqueda en vivo, con el mismo formato que el resto del KB. */
export function renderSearchResults(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return "";
  return renderRows(rows);
}
