import { addDaysISO } from "@/lib/time/slots";

/**
 * Día que el cliente pidió en su mensaje ("mañana", "el viernes", "27 de
 * noviembre", "dentro de 2 meses"), calculado por código y no por el modelo.
 *
 * Sin esto, cuando el modelo olvidaba mandar `day` en offer_slots el sistema
 * ofrecía los horarios más cercanos a HOY aunque el cliente hubiera pedido
 * otra fecha. Devuelve YYYY-MM-DD o null si el mensaje no nombra ninguna
 * fecha reconocible (entonces se usa lo que traiga el modelo).
 */

const WEEKDAYS: Record<string, number> = {
  domingo: 0,
  lunes: 1,
  martes: 2,
  miercoles: 3,
  jueves: 4,
  viernes: 5,
  sabado: 6,
};

const MONTHS: Record<string, number> = {
  enero: 1,
  febrero: 2,
  marzo: 3,
  abril: 4,
  mayo: 5,
  junio: 6,
  julio: 7,
  agosto: 8,
  septiembre: 9,
  setiembre: 9,
  octubre: 10,
  noviembre: 11,
  diciembre: 12,
};

const NUMBER_WORDS: Record<string, number> = {
  un: 1,
  una: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  doce: 12,
};

function norm(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

function weekdayOf(iso: string): number {
  return new Date(`${iso}T00:00:00Z`).getUTCDay();
}

function toNumber(raw: string): number | null {
  if (/^\d+$/.test(raw)) return Number(raw);
  return NUMBER_WORDS[raw] ?? null;
}

function isoDate(y: number, m: number, d: number): string | null {
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const back = new Date(`${iso}T00:00:00Z`);
  if (
    Number.isNaN(back.getTime()) ||
    back.getUTCMonth() + 1 !== m ||
    back.getUTCDate() !== d
  ) {
    return null;
  }
  return iso;
}

/** `todayISO` es HOY en la zona del negocio (YYYY-MM-DD). */
export function parseRequestedDay(text: string, todayISO: string): string | null {
  const t = norm(text);
  const [ty, tm] = todayISO.split("-").map(Number) as [number, number];

  // 1. Fecha explícita: "27 de noviembre" (con o sin "el viernes" antes).
  const monthNames = Object.keys(MONTHS).join("|");
  const explicit = new RegExp(`\\b(\\d{1,2})\\s*(?:de\\s+)?(${monthNames})(?:\\s+(?:de\\s+)?(\\d{4}))?\\b`).exec(t);
  if (explicit) {
    const day = Number(explicit[1]);
    const month = MONTHS[explicit[2]!]!;
    if (explicit[3]) return isoDate(Number(explicit[3]), month, day);
    let iso = isoDate(ty, month, day);
    // Sin año y ya pasó este año: se entiende el siguiente.
    if (iso && iso < todayISO) iso = isoDate(ty + 1, month, day);
    return iso;
  }

  // 2. Plazo relativo: "dentro de 2 meses", "en 3 semanas", "en 10 dias".
  const rel = /\b(?:dentro de|en)\s+(\d+|un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce)\s+(dias?|semanas?|meses|mes)\b/.exec(t);
  if (rel) {
    const n = toNumber(rel[1]!);
    if (n && n > 0) {
      const unit = rel[2]!;
      if (unit.startsWith("dia")) return addDaysISO(todayISO, n);
      if (unit.startsWith("semana")) return addDaysISO(todayISO, n * 7);
      const target = isoDate(
        ty + Math.floor((tm - 1 + n) / 12),
        ((tm - 1 + n) % 12) + 1,
        Number(todayISO.slice(8, 10))
      );
      // Día 31 en un mes de 30: se cae al último día del mes.
      return target ?? addDaysISO(todayISO, n * 30);
    }
  }

  // 3. Relativos cortos. "por la mañana" (parte del día) NO es "mañana".
  if (/\bpasado manana\b/.test(t)) return addDaysISO(todayISO, 2);
  if (/(?<!\bla )(?<!\besta )(?<!\bde )(?<!\ben )\bmanana\b/.test(t)) {
    return addDaysISO(todayISO, 1);
  }
  if (/\bhoy\b/.test(t)) return todayISO;

  // 4. "la próxima semana": el lunes siguiente.
  if (/\b(?:proxima|siguiente)\s+semana\b/.test(t)) {
    const dow = weekdayOf(todayISO);
    return addDaysISO(todayISO, ((8 - dow) % 7) || 7);
  }

  // 5. Día de la semana: el siguiente que caiga (nunca hoy).
  const wd = new RegExp(`\\b(${Object.keys(WEEKDAYS).join("|")})\\b`).exec(t);
  if (wd) {
    const diff = (WEEKDAYS[wd[1]!]! - weekdayOf(todayISO) + 7) % 7;
    return addDaysISO(todayISO, diff === 0 ? 7 : diff);
  }

  return null;
}
