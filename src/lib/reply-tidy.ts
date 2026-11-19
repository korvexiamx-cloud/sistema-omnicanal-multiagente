/**
 * Limpieza de lo que el agente le manda al cliente en UN turno (módulo puro, sin BD ni modelo).
 *
 * El modelo puede mandar varias burbujas (`followUps`) y a veces las usa mal: repite la pregunta con otras palabras,
 * agrega una segunda pregunta, o abre con «Un momento, por favor» justo antes de lo que ya trae. El cliente lo ve como
 * un robot que no escucha. Aquí se deja UNA respuesta limpia, sin cambiar lo que el modelo quiso decir:
 *  - fuera las frases de relleno que no dicen nada («Un momento, por favor»);
 *  - fuera las burbujas que repiten a otra (o a lo que ya dijo antes);
 *  - UNA sola pregunta por turno: las demás preguntas se quitan (la primera es la que manda);
 *  - burbujas cortas y sin listas se funden en un solo mensaje.
 */

/** Frases que solo ocupan lugar: no informan ni preguntan nada. */
const FILLER = [
  /^(un|\w+) momento(s|cito)?(,? (por favor|porfa))?[.!…]*$/i,
  /^dame un momento(cito)?(,? (por favor|porfa))?[.!…]*$/i,
  /^perm[ií]teme un momento(cito)?(,? por favor)?[.!…]*$/i,
  /^un segundo(,? por favor)?[.!…]*$/i,
  /^ya te (muestro|paso|comparto|ofrezco|mando|env[ií]o)( los| las| algunos| algunas)?( horarios| opciones| disponibilidad)?[.!…]*$/i,
  /^d[eé]jame (revisar|checar|ver|consultar|verificar)( la agenda| la disponibilidad| los horarios)?[.!…]*$/i,
];

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9ñ\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Frases de un texto, conservando su puntuación. Las líneas de una lista («➡️ 10:00») cuentan como una sola. */
function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const hasQuestion = (s: string) => /[¿?]/.test(s);
const isListy = (s: string) => /(^|\n)\s*(➡️|•|▪️|-\s|\d+[.)]\s|[✅✔️📅🕐])/u.test(s) || s.split("\n").length > 3;

function isFiller(sentence: string): boolean {
  const t = sentence.trim();
  return FILLER.some((re) => re.test(t));
}

/** Quita las frases de relleno de un texto. Si TODO era relleno, lo deja como estaba (no se manda vacío). */
export function stripFiller(text: string): string {
  const lines = text.split("\n");
  const cleaned = lines
    .map((line) => {
      const kept = sentences(line).filter((s) => !isFiller(s));
      return kept.join(" ");
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned || text.trim();
}

/** Palabras de la pregunta, para saber si dos preguntas piden lo mismo. */
function bag(s: string): Set<string> {
  return new Set(norm(s).split(" ").filter((w) => w.length > 2));
}

function overlap(a: string, b: string): number {
  const A = bag(a);
  const B = bag(b);
  if (A.size === 0 || B.size === 0) return 0;
  let shared = 0;
  for (const w of A) if (B.has(w)) shared++;
  return shared / Math.min(A.size, B.size);
}

/** Quita de un texto las frases que son PREGUNTAS (deja el resto). */
function withoutQuestions(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      sentences(line)
        .filter((s) => !hasQuestion(s))
        .join(" ")
    )
    .filter((l) => l.trim())
    .join("\n")
    .trim();
}

/** Una burbuja ya dicha (en este mismo turno o en los mensajes anteriores del agente). */
function isRepeat(candidate: string, said: string[]): boolean {
  const c = norm(candidate);
  if (!c) return true;
  return said.some((s) => {
    const n = norm(s);
    if (!n) return false;
    if (n.includes(c) && c.length >= 12) return true;
    return overlap(candidate, s) >= 0.8 && Math.min(bag(candidate).size, bag(s).size) >= 3;
  });
}

/**
 * Tope de burbujas extra por turno. El plan de mensajes es limitado y cada burbuja cuenta: el esquema deja 5, pero
 * más de 2 es un muro de mensajes (y gasto).
 */
const MAX_FOLLOWUP_BUBBLES = 2;
/** Debajo de esto, burbujas sueltas y sin listas se funden en UN solo mensaje. */
const MERGE_MAX_CHARS = 700;
/** Largo objetivo de una respuesta de chat: corta pero cálida. Una lista o ficha no se recorta. */
const MAX_REPLY_CHARS = 380;

/** Largo de respuesta que configuró el negocio (`responseLength`): breve = el de siempre; detallado = sin recorte. */
export type ResponseLengthSetting = "breve" | "normal" | "detallado" | null | undefined;
export function maxCharsFor(length: ResponseLengthSetting): number {
  if (length === "detallado") return Number.POSITIVE_INFINITY;
  if (length === "normal") return 700;
  return MAX_REPLY_CHARS;
}

/** Datos que no se pueden perder al acortar: cifras, enlaces, correos, claves/códigos. */
const HAS_DATA = /\d|https?:\/\/|www\.|@|\b[A-Z0-9]{5,}\b/;

/**
 * Acorta una respuesta larga SIN cortar a media frase: conserva las primeras frases hasta el tope y, si había una
 * pregunta al final (lo que mueve la conversación), la conserva. Un texto con lista, ficha o línea de datos no se toca.
 */
export function condenseReply(text: string, max = MAX_REPLY_CHARS): string {
  const t = text.trim();
  if (t.length <= max || isListy(t)) return t;
  const parts = sentences(t);
  if (parts.length <= 1) return t;
  const question = [...parts].reverse().find((s) => hasQuestion(s));
  const body: string[] = [];
  let used = 0;
  for (const part of parts) {
    if (part === question) continue;
    const next = used + part.length + (body.length ? 1 : 0);
    if (next > max - (question ? question.length + 1 : 0) && body.length > 0) break;
    body.push(part);
    used = next;
  }
  // Acortar es solo para la plática: si lo que se quitaría trae cifras, enlaces o claves, el texto se queda completo.
  const dropped = parts.filter((p) => p !== question && !body.includes(p));
  if (dropped.some((p) => HAS_DATA.test(p))) return t;
  const out = [...body, ...(question ? [question] : [])].join(" ").trim();
  return out || t;
}

/** Una respuesta suelta (sin burbujas extra): sin relleno y sin pasar del largo de un chat. */
export function tidyText(text: string, length?: ResponseLengthSetting): string {
  return condenseReply(stripFiller(text), maxCharsFor(length));
}

/**
 * Quita de un texto las frases que ya se le dijeron al cliente en los mensajes anteriores (el modelo a veces arranca
 * repitiendo su respuesta anterior antes de contestar lo nuevo). Si TODO era repetido, lo deja como estaba.
 */
export function dropRepeatedSentences(text: string, previous: string[]): string {
  if (previous.length === 0) return text;
  const said = previous.flatMap((p) => sentences(p)).filter((s) => s.length >= 25);
  if (said.length === 0) return text;
  const lines = text.split("\n").map((line) => {
    const parts = sentences(line);
    const kept = parts.filter((s) => s.length < 25 || !said.some((p) => overlap(s, p) >= 0.85 && Math.min(bag(s).size, bag(p).size) >= 4));
    return kept.length === parts.length ? line : kept.join(" ");
  });
  const out = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  // Si el cliente repitió su pregunta, repetir la respuesta es lo correcto: no se deja SOLO la pregunta de cierre.
  const onlyQuestions = out.length > 0 && sentences(out).every((s) => hasQuestion(s));
  const hadAnswer = sentences(text).some((s) => !hasQuestion(s));
  if (onlyQuestions && hadAnswer) return text;
  return out || text;
}

export function tidyReply(
  text: string,
  followUps: string[] = [],
  /** Lo último que el agente ya le dijo al cliente (para no repetirlo en una burbuja extra). */
  previous: string[] = [],
  length?: ResponseLengthSetting
): { text: string; followUps: string[] } {
  const max = maxCharsFor(length);
  const main = condenseReply(dropRepeatedSentences(stripFiller(text), previous.slice(-4)), max);
  const said: string[] = [main, ...previous.slice(-3)];
  let questionKept = hasQuestion(main);
  const kept: string[] = [];

  for (const raw of followUps) {
    let bubble = condenseReply(stripFiller(raw.trim()), max);
    if (!bubble || isFiller(bubble)) continue;
    if (isRepeat(bubble, said)) continue;
    // UNA sola pregunta por turno: si ya hay una, esta burbuja conserva solo lo que NO es pregunta.
    if (hasQuestion(bubble)) {
      if (questionKept) {
        bubble = withoutQuestions(bubble);
        if (!bubble || isRepeat(bubble, said)) continue;
      } else {
        questionKept = true;
      }
    }
    kept.push(bubble);
    said.push(bubble);
    if (kept.length >= MAX_FOLLOWUP_BUBBLES) break;
  }

  // Un solo mensaje cuando todo es corto y sin listas.
  const all = [main, ...kept];
  if (kept.length > 0 && all.every((m) => !isListy(m)) && all.join("\n\n").length <= MERGE_MAX_CHARS) {
    return { text: all.join("\n\n"), followUps: [] };
  }
  return { text: main, followUps: kept };
}

/**
 * Quita del texto de la respuesta lo que solo REPITE lo que ya dice la ficha del catálogo que se manda junto (precio,
 * recámaras, m²…): el cliente la tiene ahí («Te comparto los detalles: 3 recámaras, 2 baños, $1,850,000…»). Si la
 * mayor parte del texto (sin contar preguntas ni avisos 💡) está en la ficha, se queda con la pregunta de cierre y
 * una frase de arranque sin cifras; si aporta algo nuevo, no se toca. Respuestas cortas (≤ 160) no se tocan.
 */
export function dropCardEcho(text: string, cards: string[]): string {
  const body = text.trim();
  if (body.length <= 160 || cards.length === 0) return text;
  const significant = (s: string) => norm(s).split(" ").filter((w) => /\d/.test(w) || w.length >= 5);
  const cardWords = new Set(cards.flatMap((c) => significant(c)));
  // Frases, líneas, viñetas («- **Precio:** …») y la pregunta de cierre («¿…?») por separado.
  const parts = body
    .split(/(?<=[.!?…])\s+|\n+|\s+-\s+(?=\*\*)|\s+(?=¿)/)
    .map((s) => s.trim())
    .filter(Boolean);
  const keepAlways = (s: string) => hasQuestion(s) || s.startsWith("💡");
  const content = parts.filter((s) => !keepAlways(s));
  const words = content.flatMap((s) => significant(s));
  if (words.length < 4) return text;
  const echoed = words.filter((w) => cardWords.has(w)).length;
  if (echoed / words.length < 0.5) return text;
  const lead = content[0] && !/\d/.test(content[0]) && content[0].length <= 90 ? [content[0]] : [];
  const out = parts.filter((s) => keepAlways(s) || lead.includes(s));
  return out.length > 0 ? out.join(" ").replace(/\s{2,}/g, " ").trim() : text;
}
