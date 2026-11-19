/**
 * Valores tipados de los campos propios de un artículo del Catálogo (fechas con calendario, montos con moneda,
 * medidas con unidad, duraciones, listas, sí/no…). PURO y probado: lo usan el formulario
 * (`components/settings/catalog-attribute-field.tsx`), las rutas `api/catalog`, la ficha de WhatsApp
 * (`server/catalog/caption.ts`) y el prompt del agente (`renderCatalog`).
 *
 * Todo sigue guardándose como TEXTO en `catalog_item.attributes` (sin migración). El tipo de cada campo lo declara
 * `lib/catalog-kinds.ts`; aquí no hay ningún `switch` por sección ni por clave, solo por TIPO de campo.
 *
 * Formato guardado (canónico):
 *  - date `2026-12-15` · datetime `2026-12-15T20:00` (hora de pared de la zona del NEGOCIO) · time `20:00`
 *  - timerange `09:00-18:00` · schedule `Lun, Mar, Mié 09:00-18:00`
 *  - number/integer/percent/duration `85 m²` · `5 noches` · `15 %` (rango: `6-36 meses`) · year `2022` / `2012-2020`
 *  - money `1500.00 MXN` (rango: `5000.00-100000.00 MXN`) · dimensions `30 x 20 x 10 cm`
 *  - select `Opción` · multiselect/chips `Uno; Dos; Tres` (separador «; ») · boolean `Sí` / `No`
 *  - con `detail`: el valor y, tras «: », una nota libre (`Sí: con costo extra`).
 *
 * Un texto libre ya guardado que no encaja con el tipo (p. ej. «15 de diciembre» sin año en una fecha) es `legacy`:
 * se muestra tal cual, no se pierde ni se rechaza mientras nadie lo toque.
 */
import { CATALOG_KIND_META, catalogFieldMeta, resolveKind, type CatalogField, type FieldType } from "@/lib/catalog-kinds";
import { parseDurationMinutes } from "@/lib/duration";
import { CURRENCIES, parseMoneyToCents } from "@/lib/money";
import { todayInTz, zonedWallClockToUtc } from "@/lib/time/slots";

/** Zona por omisión cuando el negocio no la indica (la misma que usa la agenda). */
export const CATALOG_DEFAULT_TIMEZONE = "America/Mexico_City";
/** Separador de las listas guardadas. */
export const LIST_SEP = "; ";
export const MAX_CHIPS = 30;
const MAX_CHIP_LEN = 80;
const MAX_MONEY = 1_000_000_000_000;

export type AttrParts = {
  /** Valor simple (texto, fecha, hora, opción elegida…). */
  text?: string;
  /** Números como se teclean: valor / «desde» (a), «hasta» (b), tercera medida (c). */
  a?: string;
  b?: string;
  c?: string;
  unit?: string;
  currency?: string;
  items?: string[];
  bool?: boolean | null;
  detail?: string;
  /** Rango de horas. */
  from?: string;
  to?: string;
  days?: string[];
};

export type Parsed = { state: "empty" } | { state: "ok"; parts: AttrParts } | { state: "legacy"; raw: string };

export type AttrCtx = {
  /** Moneda del artículo, para un monto guardado sin moneda. */
  defaultCurrency?: string;
  /** «Ahora» (para el año máximo y lo vencido); por omisión, el reloj. */
  now?: Date;
  timeZone?: string;
  locale?: string;
};

export const fieldType = (f: Pick<CatalogField, "type">): FieldType => f.type ?? "text";

// ───────────────────────────── utilidades ─────────────────────────────

const strip = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Para comparar unidades: sin acentos, sin puntos ni espacios, «²» → «2». */
const normUnit = (s: string) => strip(s).replace(/²/g, "2").replace(/[.\s]+/g, "");
const stem = (s: string) => s.replace(/s$/, "");

const DURATION_UNITS = ["minutos", "horas", "días", "noches", "semanas", "meses", "años"] as const;

const UNIT_ALIASES: Record<string, string[]> = {
  km: ["kms", "kilometro", "kilometros"],
  mi: ["mill", "milla", "millas", "miles"],
  m: ["mt", "mts", "metro", "metros"],
  cm: ["cms", "centimetro", "centimetros"],
  mm: ["milimetro", "milimetros"],
  in: ["pulgada", "pulgadas", '"', "″"],
  pulgadas: ["pulgada", "in", '"', "″"],
  m2: ["mt2", "mts2", "metroscuadrados", "metrocuadrado"],
  ft2: ["sqft", "piescuadrados", "pies2"],
  ha: ["hectarea", "hectareas"],
  kg: ["kilo", "kilos", "kgs", "kilogramo", "kilogramos"],
  g: ["gr", "grs", "gramo", "gramos"],
  lb: ["libra", "libras", "lbs"],
  gb: ["giga", "gigas", "gigabyte", "gigabytes"],
  tb: ["tera", "teras", "terabyte", "terabytes"],
  mb: ["mega", "megas", "megabyte", "megabytes"],
  mp: ["mpx", "megapixel", "megapixeles"],
  minutos: ["min", "mins", "minuto"],
  horas: ["h", "hr", "hrs", "hora"],
  dias: ["dia", "d"],
  noches: ["noche"],
  semanas: ["semana", "sem"],
  meses: ["mes"],
  anos: ["ano", "a"],
  personas: ["persona", "pax"],
  piezas: ["pieza", "pzas", "pza", "pz"],
  usuarios: ["usuario"],
  alumnos: ["alumno"],
  invitados: ["invitado"],
  sesiones: ["sesion"],
  tallos: ["tallo"],
  docenas: ["docena"],
  porciones: ["porcion"],
};

const SINGULAR: Record<string, string> = {
  minutos: "minuto",
  horas: "hora",
  días: "día",
  noches: "noche",
  semanas: "semana",
  meses: "mes",
  años: "año",
  personas: "persona",
  piezas: "pieza",
  usuarios: "usuario",
  alumnos: "alumno",
  invitados: "invitado",
  sesiones: "sesión",
  tallos: "tallo",
  docenas: "docena",
  porciones: "porción",
  baños: "baño",
};

/** Unidad en singular cuando la cantidad es 1 («1 hora», «2 horas»). */
export function unitFor(unit: string, n: number): string {
  return n === 1 ? (SINGULAR[unit] ?? unit) : unit;
}

/** Unidades elegibles de un campo (las declaradas; por tipo, un conjunto razonable si faltan). */
export function unitsOf(f: CatalogField): readonly string[] {
  if (f.units?.length) return f.units;
  const t = fieldType(f);
  if (t === "percent") return ["%"];
  if (t === "duration") return DURATION_UNITS;
  if (t === "dimensions") return ["cm", "m", "mm", "in"];
  return [];
}

function matchUnit(units: readonly string[], text: string): string | null {
  const t = normUnit(text);
  if (!t) return null;
  if (t === "%") return units.find((u) => u.startsWith("%")) ?? null;
  for (const u of units) {
    const nu = normUnit(u);
    if (t === nu || stem(t) === stem(nu) || (UNIT_ALIASES[nu] ?? []).includes(t)) return u;
  }
  return null;
}

/** Número tal como lo escribe una persona: «1,500», «1500.5», «1,5», «1.500,50». */
export function parseNum(s: string): number | null {
  let t = s.trim().replace(/\s/g, "");
  if (!t) return null;
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
  else if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d+,\d{1,2}$/.test(t)) t = t.replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const canonNum = (n: number) => String(Number(n.toFixed(6)));

// ───────────────────────────── fechas y horas ─────────────────────────────

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** ¿Es un día real del calendario? (año bisiesto incluido: 29 feb solo en bisiesto). */
export function isValidIsoDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1000 || mo < 1 || mo > 12 || d < 1) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Fecha escrita a mano («15/12/2026», «15 de diciembre de 2026») → ISO, o null si no se puede asegurar. */
function dateFromLoose(s: string): string | null {
  const t = s.trim();
  if (isValidIsoDate(t)) return t;
  let m = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/.exec(t);
  if (m) {
    const iso = `${m[3]}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`;
    return isValidIsoDate(iso) ? iso : null;
  }
  m = /^(\d{1,2})\s+(?:de\s+)?([a-záéíóúñ]+)\s+(?:de(?:l)?\s+)?(\d{4})$/i.exec(t);
  if (m) {
    const mo = MONTHS.indexOf(strip(m[2]!));
    if (mo < 0) return null;
    const iso = `${m[3]}-${pad(mo + 1)}-${pad(Number(m[1]))}`;
    return isValidIsoDate(iso) ? iso : null;
  }
  return null;
}

/** «9», «9:30», «9:30 pm», «21:00» → «HH:mm» (24 h) o null. */
export function parseClock(s: string): string | null {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?)?\s*$/i.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  const mer = m[3] ? m[3].toLowerCase().replace(/[.\s]/g, "") : "";
  if (min > 59) return null;
  if (mer) {
    if (h < 1 || h > 12) return null;
    if (mer === "pm" && h < 12) h += 12;
    if (mer === "am" && h === 12) h = 0;
  }
  if (h > 23) return null;
  return `${pad(h)}:${pad(min)}`;
}

const DAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] as const;
const DAY_KEYS: Record<string, number> = {
  lun: 0, lunes: 0, mar: 1, martes: 1, mie: 2, miercoles: 2, jue: 3, jueves: 3, vie: 4, viernes: 4, sab: 5, sabado: 5, sabados: 5, dom: 6, domingo: 6, domingos: 6,
};

function dayIndex(tok: string): number | null {
  const t = strip(tok).replace(/[.\s]/g, "");
  if (t in DAY_KEYS) return DAY_KEYS[t]!;
  if (t.endsWith("s") && t.slice(0, -1) in DAY_KEYS) return DAY_KEYS[t.slice(0, -1)]!;
  return null;
}

const CLOCK_RE = String.raw`\d{1,2}(?::\d{2})?\s*(?:a\.?\s?m\.?|p\.?\s?m\.?)?`;
const RANGE_TAIL = new RegExp(String.raw`(${CLOCK_RE})\s*(?:-|–|—|a|al|hasta)\s*(${CLOCK_RE})\s*(?:hrs?\.?|h)?\s*$`, "i");

function parseDays(s: string): number[] | null {
  const t = strip(s).trim();
  if (!t) return [];
  if (/^(todos los dias|diario|todos)$/.test(t)) return [0, 1, 2, 3, 4, 5, 6];
  const out = new Set<number>();
  for (const piece of t.split(/\s*(?:,|\by\b|\se\s)\s*/)) {
    if (!piece) continue;
    const r = /^(\S+)\s+(?:a|al)\s+(\S+)$/.exec(piece);
    if (r) {
      const a = dayIndex(r[1]!);
      const b = dayIndex(r[2]!);
      if (a === null || b === null) return null;
      for (let i = a; ; i = (i + 1) % 7) {
        out.add(i);
        if (i === b) break;
        if (out.size > 7) break;
      }
      continue;
    }
    const one = dayIndex(piece);
    if (one === null) return null;
    out.add(one);
  }
  return [...out].sort((x, y) => x - y);
}

// ───────────────────────────── parseo ─────────────────────────────

const OK = (parts: AttrParts): Parsed => ({ state: "ok", parts });
const LEGACY = (raw: string): Parsed => ({ state: "legacy", raw });

function splitDetail(f: CatalogField, raw: string): { main: string; detail: string } {
  if (!f.detail) return { main: raw.trim(), detail: "" };
  const i = raw.indexOf(": ");
  if (i > 0) return { main: raw.slice(0, i).trim(), detail: raw.slice(i + 2).trim() };
  return { main: raw.trim(), detail: "" };
}

function splitList(raw: string): string[] {
  const parts = raw.includes(";") ? raw.split(";") : raw.split(/[,\n]/);
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** Opción de una lista que coincide (sin acentos ni mayúsculas) con el texto, o null. */
function matchOption(options: readonly string[] | undefined, text: string): string | null {
  const t = strip(text).trim();
  if (!t || !options) return null;
  return options.find((o) => strip(o) === t) ?? null;
}

const SEP_AFTER = /^\s*[:,;/\-–—]+\s*(.*)$/;

/** Lee el valor guardado de un campo según su tipo. Nunca lanza. */
export function parseAttr(f: CatalogField, rawIn: string | number | null | undefined, ctx: AttrCtx = {}): Parsed {
  const raw = rawIn === null || rawIn === undefined ? "" : String(rawIn).trim();
  if (!raw) return { state: "empty" };
  const type = fieldType(f);

  switch (type) {
    case "text":
    case "place":
    case "longtext":
      return OK({ text: raw });

    case "url": {
      const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : /^[\w-]+(\.[\w-]+)+(\/|$)/.test(raw) ? `https://${raw}` : raw;
      try {
        const u = new URL(withScheme);
        if (u.protocol !== "http:" && u.protocol !== "https:") return LEGACY(raw);
        return OK({ text: withScheme });
      } catch {
        return LEGACY(raw);
      }
    }
    case "email":
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw) ? OK({ text: raw.toLowerCase() }) : LEGACY(raw);
    case "phone": {
      const digits = raw.replace(/\D/g, "");
      return /^[\d\s()+\-.]+$/.test(raw) && digits.length >= 7 && digits.length <= 15 ? OK({ text: raw }) : LEGACY(raw);
    }

    case "date": {
      const iso = dateFromLoose(raw);
      return iso ? OK({ text: iso }) : LEGACY(raw);
    }
    case "datetime": {
      const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}:\d{2})$/.exec(raw);
      if (m && isValidIsoDate(m[1]!)) {
        const clock = parseClock(m[2]!);
        if (clock) return OK({ text: `${m[1]}T${clock}` });
      }
      return LEGACY(raw);
    }
    case "time": {
      const c = parseClock(raw);
      return c ? OK({ text: c }) : LEGACY(raw);
    }
    case "timerange": {
      const m = RANGE_TAIL.exec(raw);
      if (!m || raw.slice(0, m.index).trim()) return LEGACY(raw);
      const from = parseClock(m[1]!);
      const to = parseClock(m[2]!);
      return from && to ? OK({ from, to }) : LEGACY(raw);
    }
    case "schedule": {
      const m = RANGE_TAIL.exec(raw);
      const head = m ? raw.slice(0, m.index) : raw;
      const days = parseDays(head);
      if (days === null) return LEGACY(raw);
      let from: string | undefined;
      let to: string | undefined;
      if (m) {
        const a = parseClock(m[1]!);
        const b = parseClock(m[2]!);
        if (!a || !b) return LEGACY(raw);
        from = a;
        to = b;
      }
      if (days.length === 0 && !from) return LEGACY(raw);
      return OK({ days: days.map((d) => DAYS[d]!), from, to });
    }

    case "boolean": {
      const m = /^\s*(si|sí|no|true|false|verdadero|falso|yes)(?![a-záéíóúñ])(.*)$/i.exec(raw);
      if (!m) return LEGACY(raw);
      const word = strip(m[1]!);
      const bool = word === "si" || word === "true" || word === "verdadero" || word === "yes";
      const tail = m[2]!.trim();
      if (!tail) return OK({ bool });
      const sep = SEP_AFTER.exec(m[2]!);
      if (!f.detail || !sep || !sep[1]!.trim()) return LEGACY(raw);
      return OK({ bool, detail: sep[1]!.trim() });
    }

    case "select": {
      const exact = matchOption(f.options, raw);
      if (exact) return OK({ text: exact });
      if (!f.detail) return LEGACY(raw);
      const { main, detail } = splitDetail(f, raw);
      const opt = matchOption(f.options, main);
      if (opt && detail) return OK({ text: opt, detail });
      // «Bajo pedido en 5 días», «Inmediata / bajo pedido»: una opción al inicio y un separador.
      const flat = strip(raw.normalize("NFC"));
      const sorted = [...(f.options ?? [])].sort((x, y) => y.length - x.length);
      for (const o of sorted) {
        const fo = strip(o);
        if (flat.startsWith(fo)) {
          const sep = SEP_AFTER.exec(raw.normalize("NFC").slice(fo.length));
          if (sep && sep[1]!.trim()) return OK({ text: o, detail: sep[1]!.trim() });
        }
      }
      return LEGACY(raw);
    }

    case "multiselect":
    case "chips": {
      const items = splitList(raw);
      if (items.length === 0) return { state: "empty" };
      const out: string[] = [];
      for (const it of items) {
        const opt = matchOption(f.options, it);
        if (!opt && type === "multiselect") return LEGACY(raw);
        const v = opt ?? it.slice(0, MAX_CHIP_LEN);
        if (!out.some((x) => strip(x) === strip(v))) out.push(v);
      }
      return OK({ items: out });
    }

    case "dimensions": {
      const units = unitsOf(f);
      const num = String.raw`(\d[\d.,]*)`;
      const m = new RegExp(String.raw`^${num}\s*(?:[x×*]\s*${num})?\s*(?:[x×*]\s*${num})?\s*(.*)$`, "i").exec(raw);
      if (!m) return LEGACY(raw);
      const unit = m[4]!.trim() ? matchUnit(units, m[4]!) : units[0];
      const nums = [m[1], m[2], m[3]].filter((x): x is string => !!x);
      if (!unit || nums.some((n) => parseNum(n) === null)) return LEGACY(raw);
      return OK({ a: canonNum(parseNum(nums[0]!)!), b: nums[1] ? canonNum(parseNum(nums[1])!) : undefined, c: nums[2] ? canonNum(parseNum(nums[2])!) : undefined, unit });
    }

    case "money": {
      const { main, detail } = splitDetail(f, raw);
      const amt = String.raw`\$?\s*(\d[\d.,\s]*?\d|\d)`;
      const cur = String.raw`(?:\s*([A-Za-z]{3}))?`;
      const sepRe = String.raw`\s*(?:-|–|—|\sa\s)\s*`;
      const m = new RegExp(String.raw`^${amt}${f.range ? `(?:${sepRe}${amt})?` : ""}${cur}\s*$`).exec(main);
      if (!m) return LEGACY(raw);
      const a = m[1]!;
      const b = f.range ? m[2] : undefined;
      const code = (f.range ? m[3] : m[2])?.toUpperCase();
      if (code && !(CURRENCIES as readonly string[]).includes(code)) return LEGACY(raw);
      const ca = parseMoneyToCents(a);
      const cb = b ? parseMoneyToCents(b) : null;
      if (ca === null || (b && cb === null)) return LEGACY(raw);
      return OK({
        a: (ca / 100).toFixed(2),
        b: cb !== null ? (cb / 100).toFixed(2) : undefined,
        currency: code ?? ctx.defaultCurrency ?? "MXN",
        detail: detail || undefined,
      });
    }

    case "number":
    case "integer":
    case "percent":
    case "year":
    case "duration": {
      const { main, detail } = splitDetail(f, raw);
      const units = unitsOf(f);
      const hasUnit = type !== "year";
      const n = String.raw`(\d[\d.,]*)`;
      const re = f.range
        ? new RegExp(String.raw`^${n}\s*(?:(?:-|–|—|\ba\b|\bal\b)\s*${n})?\s*(.*)$`, "i")
        : new RegExp(String.raw`^${n}\s*()(.*)$`, "i");
      const m = re.exec(main);
      if (m) {
        const a = parseNum(m[1]!);
        const b = m[2] ? parseNum(m[2]) : null;
        const rest = (m[3] ?? "").trim();
        if (a !== null && (!m[2] || b !== null)) {
          if (!hasUnit) {
            if (!rest) return OK({ a: canonNum(a), b: b !== null ? canonNum(b) : undefined, detail: detail || undefined });
          } else {
            const unit = rest ? matchUnit(units, rest) : type === "duration" ? null : (units[0] ?? "");
            if (unit !== null) {
              return OK({ a: canonNum(a), b: b !== null ? canonNum(b) : undefined, unit, detail: detail || undefined });
            }
          }
        }
      }
      if (type === "duration") {
        // «1 h 30 min», «hora y media»… → minutos, si el campo los admite.
        const mins = parseDurationMinutes(main);
        if (mins !== null && mins > 0) {
          if (mins % 60 === 0 && units.includes("horas")) return OK({ a: String(mins / 60), unit: "horas", detail: detail || undefined });
          if (units.includes("minutos")) return OK({ a: String(mins), unit: "minutos", detail: detail || undefined });
        }
      }
      return LEGACY(raw);
    }
  }
}

// ───────────────────────────── serialización ─────────────────────────────

const withDetail = (f: CatalogField, main: string, detail?: string) => {
  const d = f.detail ? (detail ?? "").replace(/\s+/g, " ").trim() : "";
  return d && main ? `${main}: ${d}` : main;
};

/** Valor canónico a guardar. Cadena vacía = sin valor (o aún incompleto/ inválido). */
export function serializeAttr(f: CatalogField, p: AttrParts, ctx: AttrCtx = {}): string {
  const type = fieldType(f);
  switch (type) {
    case "text":
    case "place":
    case "url":
    case "phone":
    case "email":
      return (p.text ?? "").replace(/\s+/g, " ").trim();
    case "longtext":
      return (p.text ?? "").trim();
    case "date":
    case "datetime":
    case "time":
      return (p.text ?? "").trim();
    case "timerange":
      return p.from && p.to ? `${p.from}-${p.to}` : "";
    case "schedule": {
      const days = DAYS.filter((d) => p.days?.includes(d));
      const range = p.from && p.to ? `${p.from}-${p.to}` : "";
      return [days.join(", "), range].filter(Boolean).join(" ");
    }
    case "boolean":
      return p.bool === null || p.bool === undefined ? "" : withDetail(f, p.bool ? "Sí" : "No", p.detail);
    case "select":
      return withDetail(f, (p.text ?? "").trim(), p.detail);
    case "multiselect":
    case "chips": {
      const out: string[] = [];
      for (const it of p.items ?? []) {
        const v = it.replace(/;/g, ",").replace(/\s+/g, " ").trim().slice(0, MAX_CHIP_LEN);
        if (v && !out.some((x) => strip(x) === strip(v))) out.push(v);
      }
      return out.slice(0, MAX_CHIPS).join(LIST_SEP);
    }
    case "dimensions": {
      const nums = [p.a, p.b, p.c].map((x) => (x ?? "").trim());
      if (!nums[0]) return "";
      const used = nums.filter(Boolean);
      const parsed = used.map(parseNum);
      if (parsed.some((n) => n === null)) return "";
      return `${parsed.map((n) => canonNum(n!)).join(" x ")} ${p.unit || unitsOf(f)[0] || "cm"}`;
    }
    case "money": {
      const a = parseNum(p.a ?? "");
      if (a === null) return "";
      const b = f.range && (p.b ?? "").trim() ? parseNum(p.b!) : null;
      if (f.range && (p.b ?? "").trim() && b === null) return "";
      const cur = p.currency || ctx.defaultCurrency || "MXN";
      const amounts = b !== null && b !== a ? `${a.toFixed(2)}-${b.toFixed(2)}` : a.toFixed(2);
      return withDetail(f, `${amounts} ${cur}`, p.detail);
    }
    case "number":
    case "integer":
    case "percent":
    case "year":
    case "duration": {
      const a = parseNum(p.a ?? "");
      if (a === null) return "";
      const rawB = (p.b ?? "").trim();
      const b = f.range && rawB ? parseNum(rawB) : null;
      if (f.range && rawB && b === null) return "";
      const range = b !== null && b !== a ? `${canonNum(a)}-${canonNum(b)}` : canonNum(a);
      if (type === "year") return withDetail(f, range, p.detail);
      const unit = p.unit || unitsOf(f)[0] || "";
      const last = b !== null && b !== a ? b : a;
      const shown = unit ? ` ${unitFor(unit, last)}` : "";
      return withDetail(f, `${range}${shown}`, p.detail);
    }
  }
}

// ───────────────────────────── validación ─────────────────────────────

const TYPE_HINT: Partial<Record<FieldType, string>> = {
  date: "una fecha del calendario (AAAA-MM-DD)",
  datetime: "una fecha y hora (AAAA-MM-DDTHH:mm)",
  time: "una hora (HH:mm)",
  timerange: "un horario (por ejemplo 09:00-18:00)",
  schedule: "días y horario (por ejemplo Lun, Mar 09:00-18:00)",
  number: "un número con su unidad",
  integer: "un número entero",
  percent: "un porcentaje",
  year: "un año de cuatro dígitos",
  duration: "una cantidad con su unidad (por ejemplo 5 noches)",
  dimensions: "medidas (por ejemplo 30 x 20 x 10 cm)",
  money: "un monto con su moneda (por ejemplo 1500.00 MXN)",
  boolean: "Sí o No",
  select: "una de las opciones de la lista",
  multiselect: "opciones de la lista",
  url: "un enlace http(s) válido",
  email: "un correo válido",
  phone: "un teléfono válido",
};

function numericProblem(f: CatalogField, p: AttrParts, ctx: AttrCtx): string | null {
  const type = fieldType(f);
  const label = `«${f.label}»`;
  const nums = [p.a, p.b, p.c].filter((x): x is string => !!x).map((x) => parseNum(x));
  const year = (ctx.now ?? new Date()).getUTCFullYear();
  const min = f.min ?? (type === "year" ? 1900 : 0);
  const max = f.max ?? (type === "year" ? year + 1 : type === "percent" ? 100 : type === "money" ? MAX_MONEY : 1_000_000_000);
  for (const n of nums) {
    if (n === null) return `${label} debe ser un número.`;
    if ((type === "integer" || type === "year") && !Number.isInteger(n)) return `${label} debe ser un número entero.`;
    if (n < min || n > max) return `${label} debe estar entre ${min} y ${max}.`;
  }
  if (f.range && nums.length >= 2 && nums[0]! > nums[1]!) return `En ${label}, «hasta» no puede ser menor que «desde».`;
  if (type === "duration" && !(p.unit ?? "")) return `${label} necesita su unidad.`;
  return null;
}

/** Texto del problema de un valor (ya parseado) o null. */
function problemOf(f: CatalogField, parsed: Parsed, ctx: AttrCtx): string | null {
  const type = fieldType(f);
  if (parsed.state === "empty") return null;
  if (parsed.state === "legacy") return `«${f.label}» debe ser ${TYPE_HINT[type] ?? "un valor válido"}.`;
  const p = parsed.parts;
  if (type === "number" || type === "integer" || type === "percent" || type === "year" || type === "duration" || type === "money" || type === "dimensions") {
    return numericProblem(f, p, ctx);
  }
  if (type === "schedule" && !p.days?.length && !p.from) return `«${f.label}» necesita días u horas.`;
  return null;
}

export type Normalized = { ok: true; value: string } | { ok: false; message: string };

/** Valor de un campo → forma canónica, o un mensaje claro en español. Vacío = ok con "". */
export function normalizeAttr(f: CatalogField, raw: string | number | null | undefined, ctx: AttrCtx = {}): Normalized {
  const parsed = parseAttr(f, raw, ctx);
  if (parsed.state === "empty") return { ok: true, value: "" };
  const problem = problemOf(f, parsed, ctx);
  if (problem) return { ok: false, message: problem };
  if (parsed.state !== "ok") return { ok: false, message: `«${f.label}» no es válido.` };
  const value = serializeAttr(f, parsed.parts, ctx);
  return value ? { ok: true, value } : { ok: false, message: `«${f.label}» está incompleto.` };
}

/** Mensaje de error de un valor, o null si sirve (o está vacío). */
export function validateAttr(f: CatalogField, raw: string | number | null | undefined, ctx: AttrCtx = {}): string | null {
  const n = normalizeAttr(f, raw, ctx);
  return n.ok ? null : n.message;
}

/** ¿El valor guardado es un texto libre que no encaja con el tipo del campo? */
export function isLegacyValue(f: CatalogField, raw: string | number | null | undefined, ctx: AttrCtx = {}): boolean {
  return parseAttr(f, raw, ctx).state === "legacy";
}

function sortKey(f: CatalogField, raw: string): string | null {
  const t = fieldType(f);
  const p = parseAttr(f, raw);
  if (p.state !== "ok" || !p.parts.text) return null;
  return t === "date" || t === "datetime" || t === "time" ? p.parts.text : null;
}

export type AttributeProblem = { key: string; message: string };

/**
 * Valida y normaliza los atributos de un artículo de la sección `kind`. Las claves sin metadato (campos libres) no se
 * tocan. Un valor igual al ya guardado (`existing`) NO se rechaza aunque sea texto libre antiguo: lo que nadie tocó se
 * conserva. Fechas relacionadas (`after`): el fin no puede anteceder al inicio.
 */
export function normalizeAttributes(
  kind: string | null | undefined,
  attributes: Record<string, string | number | null>,
  existing: Record<string, string | number | null> | null | undefined,
  ctx: AttrCtx = {}
): { ok: true; attributes: Record<string, string | number | null> } | { ok: false; problems: AttributeProblem[] } {
  const k = resolveKind(kind);
  const out: Record<string, string | number | null> = {};
  const problems: AttributeProblem[] = [];
  const prev = existing ?? {};
  for (const [key, value] of Object.entries(attributes)) {
    const meta = CATALOG_KIND_META[k].fields.find((x) => x.key === key);
    if (!meta || value === null || value === "" || value === undefined) {
      out[key] = value as string | number | null;
      continue;
    }
    if (typeof value === "string" && prev[key] !== undefined && String(prev[key]) === value) {
      out[key] = value;
      continue;
    }
    const n = normalizeAttr(meta, value, ctx);
    if (n.ok) out[key] = n.value || null;
    else problems.push({ key, message: n.message });
  }
  for (const f of CATALOG_KIND_META[k].fields) {
    if (!f.after) continue;
    const a = out[f.key];
    const b = out[f.after];
    if (typeof a !== "string" || typeof b !== "string" || !a || !b) continue;
    const changed = String(prev[f.key] ?? "") !== a || String(prev[f.after] ?? "") !== b;
    if (!changed) continue;
    const other = CATALOG_KIND_META[k].fields.find((x) => x.key === f.after);
    const ka = sortKey(f, a);
    const kb = other ? sortKey(other, b) : null;
    if (ka && kb && ka < kb) problems.push({ key: f.key, message: `«${f.label}» no puede ser anterior a «${other!.label}».` });
  }
  return problems.length ? { ok: false, problems } : { ok: true, attributes: out };
}

// ───────────────────────────── presentación ─────────────────────────────

const isEn = (locale?: string) => (locale ?? "es-MX").toLowerCase().startsWith("en");

function fmtNumber(n: number, locale: string, maxFraction = 6): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: maxFraction }).format(n);
}

function fmtMoney(amount: number, currency: string, locale: string): string {
  try {
    const n = new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
    return `${n} ${currency}`;
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

const utcDate = (iso: string, clock = "00:00") => {
  const [y, mo, d] = iso.split("-").map(Number) as [number, number, number];
  const [h, mi] = clock.split(":").map(Number) as [number, number];
  return new Date(Date.UTC(y, mo - 1, d, h, mi));
};

export function fmtDate(iso: string, locale = "es-MX"): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(utcDate(iso));
}
export function fmtClock(hhmm: string, locale = "es-MX"): string {
  return new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone: "UTC" }).format(utcDate("2000-01-01", hhmm));
}

function groupDays(days: string[], en: boolean): string {
  const idx = DAYS.map((d, i) => (days.includes(d) ? i : -1)).filter((i) => i >= 0);
  if (idx.length === 7) return en ? "Every day" : "Todos los días";
  const parts: string[] = [];
  let i = 0;
  while (i < idx.length) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1] === idx[j]! + 1) j++;
    if (j - i >= 2) parts.push(`${DAYS[idx[i]!]} ${en ? "to" : "a"} ${DAYS[idx[j]!]}`);
    else for (let k = i; k <= j; k++) parts.push(DAYS[idx[k]!]!);
    i = j + 1;
  }
  return parts.join(", ");
}

/** Texto legible de un valor guardado («15 de diciembre de 2026», «85 m²», «$1,500.00 MXN», «Sí»). El texto libre antiguo sale tal cual. */
export function formatAttr(f: CatalogField, rawIn: string | number | null | undefined, ctx: AttrCtx = {}): string {
  const raw = rawIn === null || rawIn === undefined ? "" : String(rawIn).trim();
  if (!raw) return "";
  const parsed = parseAttr(f, raw, ctx);
  if (parsed.state !== "ok") return raw;
  const p = parsed.parts;
  const locale = ctx.locale ?? "es-MX";
  const en = isEn(locale);
  const type = fieldType(f);
  const note = (s: string) => (p.detail ? `${s} (${p.detail})` : s);
  switch (type) {
    case "date":
      return fmtDate(p.text!, locale);
    case "datetime": {
      const [d, t] = p.text!.split("T") as [string, string];
      return new Intl.DateTimeFormat(locale, { dateStyle: "long", timeStyle: "short", timeZone: "UTC" }).format(utcDate(d, t));
    }
    case "time":
      return fmtClock(p.text!, locale);
    case "timerange":
      return `${fmtClock(p.from!, locale)} ${en ? "to" : "a"} ${fmtClock(p.to!, locale)}`;
    case "schedule": {
      const days = p.days?.length ? groupDays(p.days, en) : "";
      const range = p.from && p.to ? `${fmtClock(p.from, locale)} ${en ? "to" : "a"} ${fmtClock(p.to, locale)}` : "";
      return [days, range].filter(Boolean).join(" · ");
    }
    case "boolean":
      return note(p.bool ? (en ? "Yes" : "Sí") : "No");
    case "select":
      return note(p.text!);
    case "multiselect":
    case "chips":
      return (p.items ?? []).join(", ");
    case "dimensions": {
      const nums = [p.a, p.b, p.c].filter(Boolean).map((x) => fmtNumber(Number(x), locale));
      return `${nums.join(" × ")} ${p.unit ?? ""}`.trim();
    }
    case "money": {
      const cur = p.currency || "MXN";
      const a = fmtMoney(Number(p.a), cur, locale);
      const b = p.b ? fmtMoney(Number(p.b), cur, locale) : "";
      return note(b && p.b !== p.a ? `${a} ${en ? "to" : "a"} ${b}` : a);
    }
    case "year":
      return note(p.b && p.b !== p.a ? `${p.a} ${en ? "to" : "a"} ${p.b}` : p.a!);
    case "number":
    case "integer":
    case "percent":
    case "duration": {
      const a = Number(p.a);
      const b = p.b ? Number(p.b) : null;
      const unit = p.unit ?? "";
      const last = b ?? a;
      const u = unit ? ` ${unitFor(unit, last)}` : "";
      const body = b !== null && b !== a ? `${fmtNumber(a, locale)} ${en ? "to" : "a"} ${fmtNumber(b, locale)}${u}` : `${fmtNumber(a, locale)}${u}`;
      return note(body);
    }
    default:
      return p.text ?? raw;
  }
}

// ───────────────────────────── vigencia (fechas pasadas) ─────────────────────────────

/** Instante en que ocurre un valor de fecha/fecha-hora guardado (hora de pared de la zona del negocio). */
export function attrInstant(f: CatalogField, raw: string | number | null | undefined, timeZone = CATALOG_DEFAULT_TIMEZONE): Date | null {
  const p = parseAttr(f, raw);
  if (p.state !== "ok" || !p.parts.text) return null;
  const type = fieldType(f);
  if (type === "date") return zonedWallClockToUtc(p.parts.text, "23:59", timeZone);
  if (type === "datetime") {
    const [d, t] = p.parts.text.split("T") as [string, string];
    return zonedWallClockToUtc(d, t, timeZone);
  }
  return null;
}

/** ¿Ya pasó este valor de fecha (o fecha y hora) comparado con «ahora» en la zona del negocio? */
export function isPastValue(f: CatalogField, raw: string | number | null | undefined, now: Date, timeZone = CATALOG_DEFAULT_TIMEZONE): boolean {
  const p = parseAttr(f, raw);
  if (p.state !== "ok" || !p.parts.text) return false;
  if (fieldType(f) === "date") return p.parts.text < todayInTz(now, timeZone);
  const at = attrInstant(f, raw, timeZone);
  return at !== null && at.getTime() < now.getTime();
}

export type PastInfo = {
  /** El artículo ya no está vigente (su fecha principal pasó). */
  itemPast: boolean;
  /** Campos de fecha cuyo valor ya pasó. */
  pastKeys: Set<string>;
};

export function pastInfo(
  kind: string | null | undefined,
  attributes: Record<string, string | number | null> | null | undefined,
  opts: { now?: Date; timeZone?: string } = {}
): PastInfo {
  const now = opts.now ?? new Date();
  const tz = opts.timeZone ?? CATALOG_DEFAULT_TIMEZONE;
  const info: PastInfo = { itemPast: false, pastKeys: new Set() };
  if (!attributes) return info;
  let mainChecked = false;
  for (const f of CATALOG_KIND_META[resolveKind(kind)].fields) {
    if (!f.expires) continue;
    const v = attributes[f.key];
    if (v === undefined || v === null || v === "") continue;
    const past = isPastValue(f, v, now, tz);
    if (past) info.pastKeys.add(f.key);
    if (f.expires === "item" && !mainChecked) {
      mainChecked = true;
      info.itemPast = past;
    }
  }
  return info;
}

/** Texto de un atributo ya formateado, con la marca de fecha pasada cuando corresponde. */
export function describeAttribute(
  kind: string | null | undefined,
  key: string,
  raw: string | number | null | undefined,
  ctx: AttrCtx & { past?: PastInfo } = {}
): { label: string; emoji: string | null; text: string; past: boolean } {
  const meta = catalogFieldMeta(key, kind);
  const text = meta ? formatAttr(meta, raw, ctx) : String(raw ?? "");
  const past = !!ctx.past?.pastKeys.has(key);
  return { label: meta?.label ?? key, emoji: meta?.emoji ?? null, text: past ? `${text} (fecha pasada)` : text, past };
}

/** ¿Este campo ocupa el renglón completo del formulario (listas, horarios, medidas, textos largos)? */
export function isWideField(f: CatalogField): boolean {
  const t = fieldType(f);
  return t === "longtext" || t === "chips" || t === "multiselect" || t === "schedule" || t === "dimensions" || (f.range === true && t !== "year");
}
