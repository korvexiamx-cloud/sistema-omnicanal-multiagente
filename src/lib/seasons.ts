/**
 * Temporadas del login: el fondo (partículas, resplandores) y un detalle en el
 * logo cambian solos según la fecha. Puro (sin React ni red) para testearlo.
 * Para mover fechas o agregar una temporada basta editar `SEASONS`.
 */

export type SeasonId =
  | "normal"
  | "ano-nuevo"
  | "san-valentin"
  | "primavera"
  | "dia-del-nino"
  | "dia-de-las-madres"
  | "dia-del-padre"
  | "verano"
  | "independencia"
  | "halloween"
  | "dia-de-muertos"
  | "otono"
  | "navidad";

export type Season = {
  id: SeasonId;
  name: string;
  emoji: string;
  /** Figuras que flotan en el fondo (emoji). Vacío = red neuronal de siempre. */
  glyphs: string[];
  /** Hacia dónde se mueven. */
  motion: "fall" | "rise";
  /** Colores "r,g,b" de los dos resplandores. */
  glow: [string, string];
  /** Giro de tono de la rejilla de hexágonos (grados). */
  gridHue: number;
  /** Rangos "MM-DD" a "MM-DD", inclusivos; pueden cruzar el fin de año. */
  ranges: [string, string][];
};

/** Orden = prioridad si dos temporadas se llegaran a traslapar. */
export const SEASONS: Season[] = [
  { id: "ano-nuevo", name: "Año Nuevo", emoji: "🎆", glyphs: ["✨", "🎉", "🥂", "🎆"], motion: "rise", glow: ["250,204,21", "148,163,184"], gridHue: 150, ranges: [["12-28", "01-03"]] },
  { id: "navidad", name: "Navidad", emoji: "🎄", glyphs: ["❄️", "❄️", "❄️", "⭐", "🎁"], motion: "fall", glow: ["220,38,38", "22,163,74"], gridHue: -40, ranges: [["12-01", "12-27"], ["01-04", "01-06"]] },
  { id: "san-valentin", name: "San Valentín", emoji: "💘", glyphs: ["💗", "💘", "💕", "❤️"], motion: "rise", glow: ["244,63,94", "236,72,153"], gridHue: 88, ranges: [["02-07", "02-15"]] },
  { id: "primavera", name: "Primavera", emoji: "🌸", glyphs: ["🌸", "🌷", "🦋", "🌼"], motion: "fall", glow: ["244,114,182", "74,222,128"], gridHue: 78, ranges: [["03-19", "03-23"]] },
  { id: "dia-del-nino", name: "Día del Niño", emoji: "🎈", glyphs: ["🎈", "⭐", "🧸", "🎠"], motion: "rise", glow: ["56,189,248", "250,204,21"], gridHue: -52, ranges: [["04-26", "04-30"]] },
  { id: "dia-de-las-madres", name: "Día de las Madres", emoji: "💐", glyphs: ["🌹", "💐", "🌷", "💕"], motion: "fall", glow: ["244,114,182", "251,146,60"], gridHue: 93, ranges: [["05-03", "05-10"]] },
  { id: "dia-del-padre", name: "Día del Padre", emoji: "👔", glyphs: ["⭐", "🏆", "⚽", "👔"], motion: "fall", glow: ["37,99,235", "148,163,184"], gridHue: -32, ranges: [] },
  { id: "verano", name: "Verano", emoji: "☀️", glyphs: ["☀️", "🌴", "🌊", "🍉"], motion: "fall", glow: ["251,146,60", "250,204,21"], gridHue: 138, ranges: [["06-21", "06-25"]] },
  { id: "independencia", name: "Independencia", emoji: "🇲🇽", glyphs: ["🇲🇽", "🎉", "🌶️", "🎺"], motion: "fall", glow: ["22,163,74", "220,38,38"], gridHue: -122, ranges: [["09-10", "09-17"]] },
  { id: "halloween", name: "Halloween", emoji: "🎃", glyphs: ["🎃", "🦇", "👻", "🕸️"], motion: "fall", glow: ["249,115,22", "147,51,234"], gridHue: 136, ranges: [["10-15", "10-31"]] },
  { id: "dia-de-muertos", name: "Día de Muertos", emoji: "💀", glyphs: ["💀", "🌼", "🕯️", "🦋"], motion: "rise", glow: ["249,115,22", "217,70,239"], gridHue: 68, ranges: [["11-01", "11-03"]] },
  { id: "otono", name: "Otoño", emoji: "🍂", glyphs: ["🍂", "🍁", "🌰"], motion: "fall", glow: ["217,119,6", "180,83,9"], gridHue: 143, ranges: [["09-22", "09-26"]] },
];

export const NORMAL_SEASON: Season = {
  id: "normal",
  name: "Normal",
  emoji: "💠",
  glyphs: [],
  motion: "fall",
  glow: ["124,92,255", "0,198,245"],
  gridHue: 0,
  ranges: [],
};

const pad = (n: number) => String(n).padStart(2, "0");

/** Zona horaria de la plataforma para decidir "qué día es" (Mexicali = hora del Pacífico). */
const SEASON_TIMEZONE = "America/Tijuana";

function inRange(md: string, [from, to]: [string, string]): boolean {
  return from <= to ? md >= from && md <= to : md >= from || md <= to;
}

/** Tercer domingo de junio del año dado (día del mes). */
export function thirdSundayOfJune(year: number): number {
  const firstDow = new Date(Date.UTC(year, 5, 1)).getUTCDay(); // 0 = domingo
  const firstSunday = 1 + ((7 - firstDow) % 7);
  return firstSunday + 14;
}

/** Temporada vigente para una fecha (por defecto, hoy en Mexicali). */
export function seasonForDate(date: Date = new Date(), timeZone: string = SEASON_TIMEZONE): Season {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const year = get("year");
  const md = `${pad(get("month"))}-${pad(get("day"))}`;

  // Día del Padre: de la semana anterior al tercer domingo hasta ese domingo.
  const sunday = thirdSundayOfJune(year);
  const fatherRange: [string, string] = [`06-${pad(sunday - 6)}`, `06-${pad(sunday)}`];

  for (const s of SEASONS) {
    const ranges = s.id === "dia-del-padre" ? [fatherRange] : s.ranges;
    if (ranges.some((r) => inRange(md, r))) return s;
  }
  return NORMAL_SEASON;
}

/** Temporada pedida por `?tema=` (para probar antes de la fecha); null si no es válida. */
export function seasonFromParam(value: string | null | undefined): Season | null {
  if (!value) return null;
  if (value === "normal") return NORMAL_SEASON;
  return SEASONS.find((s) => s.id === value) ?? null;
}
