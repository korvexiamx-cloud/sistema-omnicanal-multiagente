/**
 * Preguntas frecuentes del conocimiento (entradas «P / R») que el CÓDIGO contesta literal, sin modelo.
 *
 * Solo cuando la pregunta del cliente es CASI IDÉNTICA a una pregunta guardada: se comparan las palabras con contenido
 * (sin «de», «el», «su»…), con umbral alto y un margen sobre la segunda mejor. Una pregunta con un dato de más
 * («…los sábados») ya no coincide y la contesta el modelo con todo el conocimiento. Ante la duda, null.
 *
 * Módulo puro (sin BD ni red): lo usa el pipeline y las pruebas.
 */

const STOP = new Set([
  "de", "del", "la", "las", "el", "los", "lo", "un", "una", "unos", "unas", "que", "cual", "cuales", "es", "son", "y", "o", "a", "al",
  "en", "con", "para", "por", "se", "me", "mi", "mis", "su", "sus", "tu", "tus", "hay", "ustedes", "uds", "porfa", "favor", "hola",
  "buenas", "buenos", "dias", "tardes", "noches", "podrian", "podria", "pueden", "puedes", "puede", "saber", "quisiera", "quiero",
  "gustaria", "decirme", "indicarme", "informarme", "sobre", "acerca", "tienen", "tiene", "manejan", "cuentan", "si", "no", "mas", "muy",
]);

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Palabras con contenido de una pregunta. */
function contentWords(text: string): Set<string> {
  return new Set(norm(text).split(" ").filter((w) => w.length >= 2 && !STOP.has(w)));
}

/** El cliente quiere HACER algo (agendar, cancelar, quejarse…): eso no es una pregunta frecuente. */
const ACTION_OR_COMPLAINT =
  /\b(agend\w*|cita|reserv\w*|apart\w*|cancel\w*|reprogram\w*|mover|cambiar|queja|reclamo|urgente|urgencia|dolor|molest\w*|enojad\w*|pesimo|estafa|fraude|humano|persona|asesor|ayudame)\b/;

const THRESHOLD = 0.8;
const MARGIN = 0.15;
const MIN_WORDS = 2;
/** Palabras mínimas para que «todo lo que dijo está en la pregunta guardada» valga como coincidencia. */
const CONTAINED_MIN_WORDS = 3;
const CONTAINED_SCORE = 0.85;

type FaqEntry = { id: string; question: string | null; answer: string | null };

export function matchFaq<T extends FaqEntry>(text: string | null | undefined, entries: T[]): T | null {
  if (!text) return null;
  const raw = text.trim();
  if (!raw || raw.length > 100) return null;
  if (ACTION_OR_COMPLAINT.test(norm(raw))) return null;
  const asked = contentWords(raw);
  if (asked.size < MIN_WORDS) return null;

  const scored = entries
    .filter((e) => e.question?.trim() && e.answer?.trim())
    .map((e) => {
      const q = contentWords(e.question!);
      if (q.size < MIN_WORDS) return { e, score: 0 };
      let shared = 0;
      for (const w of asked) if (q.has(w)) shared++;
      const jaccard = shared / (asked.size + q.size - shared);
      // El cliente suele decirlo MÁS corto que la pregunta guardada («¿a qué cuenta transfiero?» vs «¿A qué cuenta
      // hago la transferencia? ¿Me pasas los datos?»): si TODAS sus palabras con contenido están en la pregunta
      // guardada y esta no es mucho más larga, cuenta como la misma pregunta. Pide 3+ palabras para no confundir
      // «precio limpieza» con cualquier pregunta que lo mencione.
      const contained = asked.size >= CONTAINED_MIN_WORDS && shared === asked.size && q.size <= asked.size * 2;
      return { e, score: contained ? Math.max(jaccard, CONTAINED_SCORE) : jaccard };
    })
    .sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best || best.score < THRESHOLD) return null;
  const second = scored[1];
  if (second && best.score - second.score < MARGIN) return null;
  return best.e;
}
