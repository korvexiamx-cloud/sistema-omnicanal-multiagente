/**
 * El menú de «¿Qué servicio te gustaría agendar?» — parte PURA y probada (tests/unit/agenda-menu-servicios.test.ts).
 *
 * Con pocos servicios se listan todos, como siempre. Un negocio con decenas (una clínica con su lista de precios
 * completa, un taller, un salón) ya no cabe en un mensaje (WhatsApp corta en ~4,000 caracteres) ni se lee: se
 * pregunta primero el ÁREA (la categoría del Catálogo) y después se listan solo los servicios de esa área.
 *
 * Sin vocabulario de ningún giro: las áreas son las categorías que el negocio puso en su Catálogo.
 */

export type MenuService = { name: string; durationMinutes: number; category: string | null };

/** Hasta cuántos servicios se listan completos; con más se pasa a áreas. */
export const SERVICE_MENU_FULL_LIMIT = 15;
/** Tope de servicios de UN área en el mensaje (una sola área rara vez pasa de aquí). */
const AREA_LIST_LIMIT = 40;
const OTHER_AREA = "Otros";

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const areaOf = (s: MenuService) => s.category?.trim() || OTHER_AREA;

/** ¿Hay tantos servicios que conviene preguntar primero el área? */
export function needsAreaMenu(count: number): boolean {
  return count > SERVICE_MENU_FULL_LIMIT;
}

/** El área que el cliente nombró en su mensaje (la única; con dos o ninguna, null). */
export function areaNamedIn(services: MenuService[], text: string | null | undefined): string | null {
  if (!text) return null;
  const t = ` ${norm(text)} `;
  const areas = [...new Set(services.map(areaOf))];
  const hits = areas.filter((a) => norm(a).length >= 3 && t.includes(` ${norm(a)} `));
  return hits.length === 1 ? hits[0]! : null;
}

/**
 * ¿El cliente contestó SOLO un área («Ortodoncia», «el área de estética», «de prevención»)? Entonces no eligió un
 * servicio aunque el nombre del área coincida con el de uno: se le muestran los servicios del área.
 */
export function areaRepliedOnly(services: MenuService[], text: string | null | undefined): string | null {
  const area = areaNamedIn(services, text);
  if (!area || !text) return null;
  const rest = norm(text)
    .split(" ")
    .filter((w) => !["el", "la", "los", "las", "de", "del", "area", "areas", "quiero", "me", "interesa", "sobre", "algo", "para", "en", "por", "favor"].includes(w))
    .join(" ");
  return rest === norm(area) ? area : null;
}

/** Cuántos servicios que coinciden con lo que dijo el cliente se listan (el resto, «…y N más»). */
const CLOSE_LIST_LIMIT = 8;

/**
 * Los servicios que coinciden con lo que el cliente escribió («quiero una limpieza el viernes»): comparten una palabra
 * distintiva suya (las que casi todos los nombres comparten, como «dental», no distinguen). Van primero los que EMPIEZAN con
 * esa palabra («Limpieza dental», no «Retiro de brackets con limpieza») y luego los demás, del nombre más corto al más largo.
 * Vacío si no coincide ninguno. Sin vocabulario de ningún giro.
 */
export function servicesMatchingText(services: MenuService[], text: string | null | undefined): MenuService[] {
  if (!text || services.length === 0) return [];
  const words = (s: string) => norm(s).split(" ").filter(Boolean);
  const df = new Map<string, number>();
  for (const s of services) for (const w of new Set(words(s.name))) df.set(w, (df.get(w) ?? 0) + 1);
  const common = (w: string) => services.length >= 3 && (df.get(w) ?? 0) / services.length >= 0.5;
  const asked = [...new Set(words(text))].filter((w) => w.length >= 5 && !/^\d+$/.test(w) && !common(w));
  if (asked.length === 0) return [];
  const same = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 5 && (a.startsWith(b) || b.startsWith(a)));
  const scored = services
    .map((s, idx) => {
      const toks = words(s.name);
      const hits = asked.filter((a) => toks.some((t) => same(a, t))).length;
      const first = asked.some((a) => same(a, toks[0] ?? "")) ? 1 : 0;
      return { s, idx, hits, first };
    })
    .filter((x) => x.hits > 0);
  // Si varios EMPIEZAN con la palabra, esos son los buscados; los demás la mencionan de pasada.
  const starting = scored.filter((x) => x.first === 1);
  const pool = starting.length >= 2 ? starting : scored;
  return pool.sort((a, b) => b.hits - a.hits || a.s.name.length - b.s.name.length || a.idx - b.idx).map((x) => x.s);
}

/**
 * El texto del menú. `header` es el encabezado que el flujo reconoce en el turno siguiente (ASK_SERVICE).
 * - pocos servicios: `➡️ nombre (N min)` por línea;
 * - muchos y sin área nombrada: si lo que dijo coincide con 2 o más servicios, esos (los que empiezan con su palabra primero);
 *   si no, la lista de áreas con cuántos servicios tiene cada una;
 * - muchos y área nombrada: los servicios de esa área.
 */
export function buildServiceMenu(input: { header: string; services: MenuService[]; customerText?: string | null }): string {
  const { header, services } = input;
  const line = (s: MenuService) => `➡️ ${s.name} (${s.durationMinutes} min)`;
  if (!needsAreaMenu(services.length)) return `${header}\n${services.map(line).join("\n")}`;

  const area = areaNamedIn(services, input.customerText);
  if (area) {
    const mine = services.filter((s) => areaOf(s) === area);
    const shown = mine.slice(0, AREA_LIST_LIMIT);
    const more = mine.length > shown.length ? `\n…y ${mine.length - shown.length} más; dime el nombre del que buscas.` : "";
    return `${header}\n📂 ${area}\n${shown.map(line).join("\n")}${more}`;
  }

  // Dijo algo que coincide con unos pocos servicios («una limpieza»): se le muestran ESOS, no las áreas.
  const close = servicesMatchingText(services, input.customerText);
  if (close.length >= 2) {
    const shown = close.slice(0, CLOSE_LIST_LIMIT);
    const more = close.length > shown.length ? `\n…y ${close.length - shown.length} más; dime el nombre del que buscas.` : "";
    return `${header}\nEstos coinciden con lo que buscas:\n${shown.map(line).join("\n")}${more}`;
  }

  const counts = new Map<string, number>();
  for (const s of services) counts.set(areaOf(s), (counts.get(areaOf(s)) ?? 0) + 1);
  const areas = [...counts].map(([a, n]) => `➡️ ${a} (${n})`).join("\n");
  return `${header}\nTenemos servicios en estas áreas; dime el área o el nombre del servicio:\n${areas}`;
}
