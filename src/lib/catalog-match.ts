/**
 * Qué artículos del catálogo encajan con lo que el cliente escribió (palabras clave contra nombre, categoría y datos
 * de cada artículo). Módulo puro. Lo usa el pipeline cuando la respuesta se refiere a «estas opciones» y no mandó
 * ninguna ficha: en vez de dejar al cliente sin ver nada, se adjuntan las 2 que mejor encajan.
 */

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Palabras que no dicen qué busca (saludos, verbos y relleno de conversación). */
const STOP = new Set([
  "hola", "buenas", "buenos", "tardes", "noches", "dias", "quiero", "quisiera", "busco", "necesito", "tengo", "para", "como",
  "algo", "unos", "unas", "esta", "este", "estos", "estas", "pero", "porque", "puedo", "puede", "pueden", "ayuda", "ayudan",
  "favor", "gracias", "mucho", "mucha", "cuanto", "cuesta", "precio", "precios", "informacion", "opciones", "opcion",
  "tienen", "tiene", "hacer", "ver", "ustedes", "mejor", "bueno", "buena", "algun", "alguna", "alguno",
]);

type Matchable = {
  id: string;
  name: string;
  category?: string | null;
  attributes?: Record<string, unknown> | null;
  available?: boolean;
};

const textOf = (i: Matchable) =>
  norm(
    [i.name, i.category ?? "", ...Object.values(i.attributes ?? {}).map((v) => (typeof v === "string" || typeof v === "number" ? String(v) : ""))].join(" ")
  );

/**
 * Palabras que el cliente usa como sinónimos de lo que el catálogo llama de otra forma («camioneta» ↔ «pickup»,
 * «depa» ↔ «departamento»). Solo AMPLÍA las palabras a buscar: nunca quita ni cambia las que ya había.
 */
const SYNONYM_GROUPS: string[][] = [
  ["camioneta", "camionetas", "pickup", "pickups", "suv", "troca", "trocas"],
  ["moto", "motos", "motocicleta", "motocicletas"],
  ["depa", "depas", "departamento", "departamentos"],
  ["casa", "casas", "vivienda", "viviendas", "inmueble", "inmuebles"],
];

function expandSynonyms(words: string[]): string[] {
  const out = new Set(words);
  for (const group of SYNONYM_GROUPS) {
    if (group.some((w) => out.has(w))) group.forEach((w) => out.add(w));
  }
  return [...out];
}

/** Hasta `max` artículos disponibles con más palabras del texto; vacío si ninguna palabra con contenido coincide. */
export function matchCatalogByWords(items: Matchable[], texts: string[], max = 2): Matchable[] {
  const baseWords = [...new Set(texts.flatMap((t) => norm(t).split(" ")).filter((w) => w.length >= 4 && !STOP.has(w)))];
  const words = expandSynonyms(baseWords);
  if (words.length === 0) return [];
  const scored = items
    .filter((i) => i.available !== false)
    .map((i, idx) => {
      const hay = ` ${textOf(i)} `;
      const hits = words.filter((w) => hay.includes(` ${w} `) || hay.includes(` ${w}`)).length;
      return { i, hits, idx };
    })
    .filter((s) => s.hits > 0)
    .sort((a, b) => b.hits - a.hits || a.idx - b.idx);
  return scored.slice(0, max).map((s) => s.i);
}

/**
 * Artículos del catálogo que el texto NOMBRA, aunque lo abrevie («Electrónica básica» por «Curso de Electrónica
 * básica»): al menos 2 palabras distintivas del nombre (las que no están en la mayoría de los nombres: «curso»,
 * «casa», «paquete»…) o la única que tiene. Módulo puro.
 */
export function namedCatalogItems<T extends { id: string; name: string }>(text: string, catalog: T[] | undefined): T[] {
  if (!catalog || catalog.length === 0) return [];
  const words = new Set(norm(text).split(" "));
  const tokens = (name: string) => norm(name).split(" ").filter((w) => w.length >= 4);
  // Palabras que casi todos los nombres comparten no distinguen a ninguno.
  const df = new Map<string, number>();
  for (const it of catalog) for (const w of new Set(tokens(it.name))) df.set(w, (df.get(w) ?? 0) + 1);
  const common = (w: string) => catalog.length >= 3 && (df.get(w) ?? 0) / catalog.length >= 0.5;
  return catalog.filter((it) => {
    const own = [...new Set(tokens(it.name))].filter((w) => !common(w));
    if (own.length === 0) return false;
    const hit = own.filter((w) => words.has(w)).length;
    return own.length === 1 ? hit === 1 : hit >= 2 && hit / own.length >= 0.6;
  });
}

/**
 * Si el texto de la respuesta nombra artículos del catálogo, esas son las fichas que van: se descartan los
 * `mediaRefs` de OTROS artículos que el modelo citó por error (el texto habla de «Electrónica básica» y salía la
 * ficha de «Impresión 3D»). Si el texto no nombra ninguno, no se toca nada.
 */
export function refsMatchingNamedItems(
  text: string,
  refs: string[] | undefined,
  catalog: { id: string; name: string }[] | undefined
): string[] | undefined {
  if (!refs || refs.length === 0 || !catalog || catalog.length === 0) return refs;
  const named = new Set(namedCatalogItems(text, catalog).map((i) => i.id));
  if (named.size === 0) return refs;
  const catalogIds = new Set(catalog.map((i) => i.id));
  return refs.filter((r) => !catalogIds.has(r) || named.has(r));
}

/**
 * Quita del texto las ENUMERACIONES de ejemplos («puedo ayudarte con limpieza, ortodoncia, blanqueamiento y revisión»,
 * «(limpieza, ortodoncia, blanqueamiento, dolor…)»): nombrar un servicio dentro de una lista de ejemplos no es ofrecerlo, y
 * antes mandaba la ficha de uno solo (el único con foto) y se comía el texto. Una oración con detalle («te recomiendo el
 * Blanqueamiento dental, que dura 2 horas, y cuesta $2,800») NO es una enumeración. Módulo puro.
 */
export function withoutServiceLists(text: string): string {
  // Paréntesis con 3 o más elementos: «(limpieza, ortodoncia, blanqueamiento…)».
  let out = text.replace(/\([^()]*(?:,[^()]*){2,}\)/g, " ");
  // Cláusulas que son una lista: tras el primer elemento (que puede traer la frase que la introduce), todos son cortos.
  out = out
    .split(/(?<=[.!?¡¿\n])/)
    .map((sentence) => {
      const pieces = sentence
        .split(/,(?!\d{3}(?!\d))|\s+y\s+|\s+o\s+/i)
        .map((p) => p.trim())
        .filter(Boolean);
      if (pieces.length < 4) return sentence;
      // Una lista de servicios son palabras: con cifras («2 horas», «$2,800») son datos de un artículo, no ejemplos.
      if (pieces.some((p) => /\d/.test(p))) return sentence;
      const short = pieces.slice(1).every((p) => p.replace(/[¡¿!?.…]/g, "").trim().split(/\s+/).length <= 3);
      return short ? " " : sentence;
    })
    .join("");
  return out;
}

/** ¿Difieren como mucho en una letra (una de más, una de menos o una cambiada)? Tolera «brakets» por «brackets». */
function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return short.slice(i) === long.slice(i + 1);
}

/**
 * El artículo cuyo NOMBRE comparte palabras con lo que el cliente escribió («ortodoncia» → «Ortodoncia (brackets)»),
 * para cuando pregunta el precio sin decir el nombre completo. Solo cuenta el nombre (no la categoría, que traería
 * todos los de la familia); en palabras de 6 letras o más tolera una letra de error. Empata → el más específico
 * (mayor proporción de las palabras de su nombre) y luego el primero del catálogo. Vacío si ninguna palabra coincide.
 * Módulo puro.
 */
export function matchCatalogByName<T extends { name: string; available?: boolean }>(items: T[], customerText: string): T | undefined {
  const words = [...new Set(norm(customerText).split(" ").filter((w) => w.length >= 4 && !STOP.has(w)))];
  if (words.length === 0) return undefined;
  let best: { item: T; hits: number; ratio: number } | undefined;
  for (const item of items) {
    if (item.available === false) continue;
    const tokens = [...new Set(norm(item.name).split(" ").filter((w) => w.length >= 4))];
    if (tokens.length === 0) continue;
    const hits = words.filter((w) => tokens.some((t) => t === w || (w.length >= 6 && t.length >= 6 && withinOneEdit(t, w)))).length;
    if (hits === 0) continue;
    const ratio = hits / tokens.length;
    if (!best || hits > best.hits || (hits === best.hits && ratio > best.ratio)) best = { item, hits, ratio };
  }
  return best?.item;
}
