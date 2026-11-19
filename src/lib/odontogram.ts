/**
 * Odontograma: el estado de cada diente de un paciente adulto (32 piezas, numeración FDI). Se guarda como UN texto
 * corto dentro del informe («16:caries,36:obturado,18:ausente»), así que viaja igual que cualquier otro campo del
 * Informe (contacto, estado, PDF) sin tabla propia. Parte pura y probada.
 */

export const TOOTH_STATES = [
  "caries",
  "obturado",
  "endodoncia",
  "corona",
  "implante",
  "extraccion",
  "ausente",
] as const;
export type ToothState = (typeof TOOTH_STATES)[number];

export const TOOTH_STATE_LABEL: Record<ToothState, string> = {
  caries: "Caries",
  obturado: "Obturado (resina o amalgama)",
  endodoncia: "Endodoncia",
  corona: "Corona",
  implante: "Implante",
  extraccion: "Extracción indicada",
  ausente: "Ausente",
};

/** Colores del diente por estado (fondo, borde); un diente sano no lleva estado. */
export const TOOTH_STATE_COLOR: Record<ToothState, { bg: string; border: string }> = {
  caries: { bg: "#fecaca", border: "#dc2626" },
  obturado: { bg: "#bfdbfe", border: "#2563eb" },
  endodoncia: { bg: "#e9d5ff", border: "#9333ea" },
  corona: { bg: "#fde68a", border: "#d97706" },
  implante: { bg: "#99f6e4", border: "#0d9488" },
  extraccion: { bg: "#fed7aa", border: "#ea580c" },
  ausente: { bg: "#e5e7eb", border: "#6b7280" },
};

/** Numeración FDI de un adulto, en el orden en que se ven en pantalla (derecha del paciente a la izquierda). */
export const UPPER_TEETH = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28] as const;
export const LOWER_TEETH = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38] as const;
const ALL_TEETH: readonly number[] = [...UPPER_TEETH, ...LOWER_TEETH];

const TOOTH_SET = new Set<number>(ALL_TEETH);
const STATE_SET = new Set<string>(TOOTH_STATES);

export type ToothMap = Partial<Record<number, ToothState>>;

/** Texto guardado → mapa. Lo que no es un diente o un estado válido se descarta (nunca lanza). */
export function parseOdontogram(raw: string | null | undefined): ToothMap {
  const out: ToothMap = {};
  for (const part of String(raw ?? "").split(",")) {
    const [n, s] = part.trim().split(":");
    const tooth = Number(n);
    if (TOOTH_SET.has(tooth) && s && STATE_SET.has(s)) out[tooth] = s as ToothState;
  }
  return out;
}

/** Mapa → texto estable (ordenado por pieza); vacío si no hay hallazgos. */
export function serializeOdontogram(map: ToothMap): string {
  return ALL_TEETH.filter((t) => map[t]).sort((a, b) => a - b).map((t) => `${t}:${map[t]}`).join(",");
}

/** ¿El texto guardado es válido tal cual (sin piezas ni estados raros)? */
export function isValidOdontogram(raw: string): boolean {
  if (raw.trim() === "") return true;
  const seen = new Set<number>();
  for (const part of raw.split(",")) {
    const [n, s, extra] = part.trim().split(":");
    const tooth = Number(n);
    if (extra !== undefined || !TOOTH_SET.has(tooth) || !s || !STATE_SET.has(s) || seen.has(tooth)) return false;
    seen.add(tooth);
  }
  return true;
}

/** «Caries: 16, 26 · Obturado: 36 · Ausente: 18», o «Sin hallazgos registrados». */
export function summarizeOdontogram(raw: string | null | undefined): string {
  const map = parseOdontogram(raw);
  const groups = TOOTH_STATES.map((s) => {
    const teeth = ALL_TEETH.filter((t) => map[t] === s).sort((a, b) => a - b);
    return teeth.length ? `${TOOTH_STATE_LABEL[s].split(" (")[0]}: ${teeth.join(", ")}` : null;
  }).filter((g): g is string => g !== null);
  return groups.length ? groups.join(" · ") : "Sin hallazgos registrados";
}


// ── Dibujo para el PDF ───────────────────────────────────────────────────────────────────────────────────────────────

/** Letra que va dentro de cada diente marcado en el dibujo. */
export const TOOTH_STATE_CODE: Record<ToothState, string> = {
  caries: "C",
  obturado: "O",
  endodoncia: "E",
  corona: "Co",
  implante: "I",
  extraccion: "X",
  ausente: "A",
};

type Rgb01 = [number, number, number];
const hex01 = (hex: string): Rgb01 => {
  const n = parseInt(hex.replace("#", ""), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

export type ToothChartData = {
  upper: number[];
  lower: number[];
  marks: Record<number, { bg: Rgb01; border: Rgb01; code: string }>;
  legend: { label: string; bg: Rgb01; border: Rgb01; code: string }[];
  summary: string;
};

/** Texto guardado → todo lo que hace falta para dibujar las dos arcadas (colores en 0-1, leyenda solo de lo usado). */
export function toothChartData(raw: string | null | undefined): ToothChartData {
  const map = parseOdontogram(raw);
  const marks: ToothChartData["marks"] = {};
  for (const [tooth, state] of Object.entries(map)) {
    if (!state) continue;
    const c = TOOTH_STATE_COLOR[state];
    marks[Number(tooth)] = { bg: hex01(c.bg), border: hex01(c.border), code: TOOTH_STATE_CODE[state] };
  }
  const used = new Set(Object.values(map));
  const legend = TOOTH_STATES.filter((st) => used.has(st)).map((st) => ({
    label: TOOTH_STATE_LABEL[st].split(" (")[0]!,
    bg: hex01(TOOTH_STATE_COLOR[st].bg),
    border: hex01(TOOTH_STATE_COLOR[st].border),
    code: TOOTH_STATE_CODE[st],
  }));
  const summary = Object.keys(marks).length > 0 ? summarizeOdontogram(raw) : "Sin hallazgos: todas las piezas sanas.";
  return { upper: [...UPPER_TEETH], lower: [...LOWER_TEETH], marks, legend, summary };
}
