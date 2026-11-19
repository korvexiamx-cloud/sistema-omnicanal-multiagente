/**
 * Traducción de textos ya pintados (ES → EN), pura y sin DOM: la usa `DomTranslator` y se prueba aparte.
 *
 * - Coincidencia EXACTA del texto (sin importar saltos/espacios) contra el diccionario.
 * - Patrones con huecos `{0}`, `{1}`… («Categoría: {0}»): el hueco toma lo que haya en el texto.
 * - Fechas en español que da `Intl` («jue 8 de oct», «5–11 De Octubre 2026») pasan a su forma en inglés.
 * Lo que no esté en el diccionario se queda en español: jamás se inventa una traducción.
 */

export type Translator = (text: string) => string;

const MONTHS: Record<string, string> = {
  ene: "Jan", enero: "January", feb: "Feb", febrero: "February", mar: "Mar", marzo: "March", abr: "Apr", abril: "April",
  may: "May", mayo: "May", jun: "Jun", junio: "June", jul: "Jul", julio: "July", ago: "Aug", agosto: "August",
  sep: "Sep", sept: "Sep", septiembre: "September", oct: "Oct", octubre: "October", nov: "Nov", noviembre: "November",
  dic: "Dec", diciembre: "December",
};
const WEEKDAYS: Record<string, string> = {
  lun: "Mon", lunes: "Monday", mar: "Tue", martes: "Tuesday", mié: "Wed", mie: "Wed", miércoles: "Wednesday",
  miercoles: "Wednesday", jue: "Thu", jueves: "Thursday", vie: "Fri", viernes: "Friday", sáb: "Sat", sab: "Sat",
  sábado: "Saturday", sabado: "Saturday", dom: "Sun", domingo: "Sunday",
};

const MONTH_RE = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|");
const WEEKDAY_RE = Object.keys(WEEKDAYS).sort((a, b) => b.length - a.length).join("|");
const DATE_WEEKDAY = new RegExp(`\\b(${WEEKDAY_RE})\\.?,? (\\d{1,2}) de (${MONTH_RE})\\.?( de (\\d{4}))?`, "gi");
const DATE_PLAIN = new RegExp(`\\b(\\d{1,2}) de (${MONTH_RE})\\.?( de (\\d{4}))?`, "gi");
const DATE_RANGE = new RegExp(`\\b(\\d{1,2})\\s?[–-]\\s?(\\d{1,2}) de (${MONTH_RE})\\.?,? (\\d{4})`, "gi");
const DATE_MONTH_YEAR = new RegExp(`\\b(${MONTH_RE})\\.? (?:de )?(\\d{4})\\b`, "gi");

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const wk = (s: string) => WEEKDAYS[s.toLowerCase()] ?? s;
const mo = (s: string) => MONTHS[s.toLowerCase()] ?? s;

/** Fechas en español → inglés (solo las que tienen forma de fecha; no toca palabras sueltas). */
export function translateDates(text: string): string {
  return text
    .replace(DATE_RANGE, (_m, a: string, b: string, m: string, y: string) => `${mo(m)} ${a}–${b}, ${y}`)
    .replace(DATE_WEEKDAY, (_m, w: string, d: string, m: string, _g: string, y?: string) =>
      `${wk(w)}, ${mo(m)} ${d}${y ? `, ${y}` : ""}`
    )
    .replace(DATE_PLAIN, (_m, d: string, m: string, _g: string, y?: string) => `${mo(m)} ${d}${y ? `, ${y}` : ""}`)
    .replace(DATE_MONTH_YEAR, (_m, m: string, y: string) => `${cap(mo(m))} ${y}`);
}

/** Más largo que esto, un texto solo se traduce si es una frase EXACTA del diccionario (sin patrones ni fechas). */
const MAX_PATTERN_TEXT = 240;

const HOLE = /\{(\d+)\}/g;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
}

type Pattern = { re: RegExp; to: string };

/** Arma el traductor a partir del diccionario (las llaves con `{n}` se vuelven patrones). */
export function buildTranslator(dict: Readonly<Record<string, string>>): Translator {
  const exact = new Map<string, string>();
  const patterns: Pattern[] = [];
  for (const [es, en] of Object.entries(dict)) {
    const key = es.replace(/\s+/g, " ").trim();
    if (HOLE.test(key)) {
      HOLE.lastIndex = 0;
      const re = new RegExp(
        "^" + escapeRe(key).replace(/\\?\{(\d+)\\?\}/g, "(.+?)").replace(/\{(\d+)\}/g, "(.+?)") + "$",
        "s"
      );
      patterns.push({ re, to: en });
    } else {
      exact.set(key, en);
      // «Guardar» ≠ «GUARDAR»: los rótulos en mayúsculas del menú y las pestañas vienen de CSS o del texto tal cual.
      const upper = key.toUpperCase();
      if (upper !== key && !exact.has(upper)) exact.set(upper, en.toUpperCase());
    }
    HOLE.lastIndex = 0;
  }
  // Patrones más específicos (más largos) primero.
  patterns.sort((a, b) => b.re.source.length - a.re.source.length);

  const cache = new Map<string, string>();
  return (text: string) => {
    const lead = /^\s*/.exec(text)?.[0] ?? "";
    const trail = /\s*$/.exec(text)?.[0] ?? "";
    const core = text.slice(lead.length, text.length - trail.length).replace(/\s+/g, " ");
    if (!core) return text;
    const hit = cache.get(core);
    if (hit !== undefined) return lead + hit + trail;

    let out: string | undefined = exact.get(core);
    // Un texto largo que no es una frase exacta del diccionario es contenido (un correo, un mensaje del
    // cliente): no se le pasan los ~140 patrones con huecos ni las fechas, que sobre 10,000 caracteres
    // bloqueaban la pantalla ~10 s (la Bandeja se quedaba en «Cargando…»).
    if (out === undefined && core.length > MAX_PATTERN_TEXT) return text;
    if (out === undefined) {
      for (const p of patterns) {
        const m = p.re.exec(core);
        if (m) {
          out = p.to.replace(HOLE, (_x, i: string) => m[Number(i) + 1] ?? "");
          HOLE.lastIndex = 0;
          break;
        }
      }
    }
    if (out === undefined) {
      const dated = translateDates(core);
      out = dated !== core ? dated : core;
    }
    if (cache.size > 5000) cache.clear();
    cache.set(core, out);
    return lead + out + trail;
  };
}
