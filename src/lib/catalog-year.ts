/**
 * Aviso cuando el cliente pide un AÑO que el catálogo no tiene y el agente ofrece otro artículo del mismo
 * nombre con otro año («Jetta 2020» → solo hay «Jetta 2019»). Módulo puro y genérico: no sabe de giros; solo
 * compara años escritos en el mensaje del cliente contra años que aparecen en el nombre de los artículos.
 * Sin año en el mensaje del cliente devuelve null (no cambia nada).
 *
 * Si el modelo NO nombró ningún artículo en su respuesta (offeredNames vacío), se buscan en todo el catálogo
 * los que comparten palabras con lo que pidió el cliente y se propone el de año más cercano.
 */

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const YEAR_RE = /(?<!\d)(19[89]\d|20[0-3]\d)(?!\d)/g;

// Un año que el cliente menciona sobre SU auto (a cuenta, venta) no es el que busca.
const OWN_ITEM_RE = /\b(a cuenta|mi (auto|carro|coche|camioneta|vehiculo|moto)|vendo|permuta|trade)\b/;

const yearsIn = (s: string): string[] => [...s.matchAll(YEAR_RE)].map((m) => m[1] as string);

const wordsIn = (s: string): Set<string> =>
  new Set(norm(s).split(" ").filter((w) => w.length >= 3 && !/^\d+$/.test(w)));

export function yearMismatchNote(
  customerText: string | null | undefined,
  offeredNames: string[],
  allNames: string[]
): string | null {
  const text = norm(customerText ?? "");
  if (!text || OWN_ITEM_RE.test(text)) return null;
  const wanted = yearsIn(text);
  if (wanted.length === 0) return null;
  const wantedWords = wordsIn(text);
  const target = Number(wanted[0]);
  const distance = (name: string) =>
    Math.min(...yearsIn(norm(name)).map((y) => Math.abs(Number(y) - target)));

  const pool =
    offeredNames.length > 0
      ? offeredNames
      : allNames.filter((n) => yearsIn(norm(n)).length > 0).sort((a, b) => distance(a) - distance(b));

  for (const name of pool) {
    const offeredYears = yearsIn(norm(name));
    if (offeredYears.length === 0 || offeredYears.some((y) => wanted.includes(y))) continue;
    const shared = [...wordsIn(name)].filter((w) => wantedWords.has(w));
    if (shared.length === 0) continue;
    // Si el catálogo SÍ tiene ese año para el mismo nombre, no hay nada que avisar.
    const exists = allNames.some((n) => {
      const words = wordsIn(n);
      return yearsIn(norm(n)).some((y) => wanted.includes(y)) && shared.some((w) => words.has(w));
    });
    if (exists) continue;
    return `No tengo el año ${wanted[0]} disponible; lo más cercano que tengo es ${name}.`;
  }
  return null;
}
