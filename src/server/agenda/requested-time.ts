/**
 * Hora que el cliente eligió entre las ofrecidas ("2", "2 pm", "a las 2 de la
 * tarde", "14:00", "6 de la tarde"), resuelta por código y no por el modelo.
 *
 * El cliente casi nunca escribe "14:00": dice "las 2". Sin esto el modelo
 * volvía a ofrecer horarios en vez de agendar. Solo se resuelve cuando la hora
 * dicha corresponde a UN horario ofrecido; si es ambigua (misma hora en dos
 * días) o no existe entre las ofertas, devuelve null y el modelo decide.
 */

type Parsed = { hour: number; minute: number; period: "am" | "pm" | null };

function norm(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

function periodOf(word: string | undefined): "am" | "pm" | null {
  if (!word) return null;
  if (/^(pm|p\.m\.?|tarde|noche)$/.test(word)) return "pm";
  if (/^(am|a\.m\.?|manana)$/.test(word)) return "am";
  return null;
}

/** Extrae la hora que dice el mensaje, o null si no parece decir ninguna. */
export function parseRequestedTime(text: string): Parsed | null {
  const t = norm(text).trim();

  // "14:00", "2:30 pm", "14.30 hrs"
  const clock = /\b(\d{1,2})[:.](\d{2})\s*(am|pm|a\.m\.?|p\.m\.?)?/.exec(t);
  if (clock) {
    const hour = Number(clock[1]);
    const minute = Number(clock[2]);
    if (hour <= 23 && minute <= 59) return { hour, minute, period: periodOf(clock[3]) };
  }

  // "2 pm", "6pm", "2 de la tarde", "6 de la noche", "9 de la manana"
  const suffixed = /\b(\d{1,2})\s*(?:(am|pm|a\.m\.?|p\.m\.?)\b|de la (tarde|noche|manana)\b)/.exec(t);
  if (suffixed) {
    const hour = Number(suffixed[1]);
    if (hour >= 1 && hour <= 12) {
      return { hour, minute: 0, period: periodOf(suffixed[2] ?? suffixed[3]) };
    }
  }

  // "a las 2", "las 2 y media", "a la 1", "a las 5 y cuarto"
  const spoken = /\ba las?\s+(\d{1,2})(?:\s+y\s+(media|cuarto))?\b|\blas?\s+(\d{1,2})(?:\s+y\s+(media|cuarto))?\s*(?:hrs?|horas)?\s*$/.exec(
    t
  );
  if (spoken) {
    const hour = Number(spoken[1] ?? spoken[3]);
    const frac = spoken[2] ?? spoken[4];
    if (hour >= 0 && hour <= 23) {
      return { hour, minute: frac === "media" ? 30 : frac === "cuarto" ? 15 : 0, period: null };
    }
  }

  // La hora seguida solo de relleno de conformidad: "10 esta bien", "las 6 me parece bien", "5 por favor",
  // "3:30 pm perfecto". Todo lo que sigue al número tiene que ser relleno, para no confundirlo con "tengo 2 hijos".
  const FILLER =
    "(?:esta(?:n)?(?: bien| perfecto)?|me parece(?: bien| perfecto)?|me queda(?: bien| perfecto)?|me sirve|me acomoda|me viene bien|" +
    "perfecto|bien|ok|okay|si|sii+|sip|dale|va|vale|por favor|porfa|pf|gracias|igual|esa|esa hora|la de las|entonces|mejor)";
  const withFiller = new RegExp(
    `^(?:(?:a|para|mejor|entonces|la de|el de)\\s+)*(?:las?\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?(?:\\s+${FILLER})+[.!]*$`
  ).exec(t);
  if (withFiller) {
    const hour = Number(withFiller[1]);
    const minute = withFiller[2] ? Number(withFiller[2]) : 0;
    if (hour >= 1 && hour <= 23 && minute <= 59) return { hour, minute, period: periodOf(withFiller[3]) };
  }

  // Mensaje que es SOLO la hora: "2", "14", "2 por favor" (corto, para no
  // confundirlo con "tengo 2 hijos").
  const bare = /^(?:a\s+)?(\d{1,2})(?:\s+(?:por favor|porfa|pf))?[.!]*$/.exec(t);
  if (bare) {
    const hour = Number(bare[1]);
    if (hour >= 1 && hour <= 23) return { hour, minute: 0, period: null };
  }
  return null;
}

type DayPart = "morning" | "afternoon";

/**
 * Parte del día que pide el cliente: «por la mañana», «a primera hora»,
 * «temprano» → mañana; «en la tarde», «por la noche», «saliendo del trabajo»
 * → tarde. Es distinto de «mañana» (el día siguiente): solo cuenta cuando va
 * con «por/en/de la» o es una frase propia de la mañana. null si no dice nada.
 */
export function parseDayPart(text: string): DayPart | null {
  const t = norm(text);
  if (/\b(?:por|en|de)\s+la\s+manana\b|\bprimera\s+hora\b|\btemprano\b|\bmatutin[oa]\b/.test(t)) {
    return "morning";
  }
  if (/\b(?:por|en|de)\s+la\s+(?:tarde|noche)\b|\bvespertin[oa]\b|\bsaliendo\s+del\s+trabajo\b|\bdespues\s+de\s+comer\b/.test(t)) {
    return "afternoon";
  }
  return null;
}

/** El más reciente que se reconozca (los textos llegan del más nuevo al más viejo). */
export function firstDayPart(texts: string[] | undefined): DayPart | null {
  for (const text of texts ?? []) {
    const part = parseDayPart(text);
    if (part) return part;
  }
  return null;
}

/**
 * Se queda con los horarios de esa parte del día (mañana: antes de las 12:00;
 * tarde: desde las 12:00). Si no queda ninguno, devuelve todos: ofrecer algo
 * es mejor que decir «no hay» por un filtro.
 */
export function filterByDayPart<T extends { startUtc: string }>(
  slots: T[],
  part: DayPart | null,
  timezone: string
): T[] {
  if (!part) return slots;
  const kept = slots.filter((s) => {
    const hour = Number(localHHMM(s.startUtc, timezone).slice(0, 2));
    return part === "morning" ? hour < 12 : hour >= 12;
  });
  return kept.length > 0 ? kept : slots;
}

/** Hora local (HH:MM, 24 h) de un instante en la zona del negocio. */
export function localHHMM(startUtc: string, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(startUtc));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return `${get("hour")}:${get("minute")}`;
}

/**
 * ¿A cuál de los horarios ofrecidos se refiere el mensaje? Devuelve su
 * `startUtc` solo si hay exactamente uno; null si no hay o es ambiguo.
 */
export function resolveChosenSlot(
  text: string,
  offers: { startUtc: string; label: string }[],
  timezone: string
): { startUtc: string; label: string } | null {
  const want = parseRequestedTime(text);
  if (!want) return null;

  // Horas candidatas (24 h). Sin am/pm y ≤ 12, puede ser de mañana o de tarde.
  const hours = new Set<number>();
  if (want.period === "pm") hours.add(want.hour < 12 ? want.hour + 12 : want.hour);
  else if (want.period === "am") hours.add(want.hour === 12 ? 0 : want.hour);
  else if (want.hour >= 13 || want.hour === 0) hours.add(want.hour);
  else {
    hours.add(want.hour);
    if (want.hour < 12) hours.add(want.hour + 12);
  }
  const targets = new Set([...hours].map((h) => `${String(h).padStart(2, "0")}:${String(want.minute).padStart(2, "0")}`));

  const matches = offers.filter((o) => targets.has(localHHMM(o.startUtc, timezone)));
  return matches.length === 1 ? matches[0]! : null;
}
