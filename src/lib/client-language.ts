/**
 * ¿El mensaje del cliente está escrito en inglés? Lo decide el CÓDIGO (sin modelo) contando palabras de uso común.
 *
 * Lo usa el agente para agregar, al final del prompt de ese turno, un recordatorio de que conteste en inglés: con mucho
 * contexto en español (catálogo, instrucciones del negocio) el modelo a veces contesta en español aunque la regla
 * general de idioma esté al inicio del prompt.
 *
 * Solo se activa con evidencia clara: al menos dos palabras en inglés y el doble que en español. Ante la duda devuelve
 * false y todo sigue exactamente igual que antes; un mensaje en español nunca activa nada.
 */
const EN_WORDS = new Set([
  "the", "and", "you", "your", "are", "is", "was", "were", "do", "does", "did", "have", "has", "had", "for", "with",
  "what", "how", "can", "could", "would", "will", "please", "hi", "hello", "hey", "thanks", "thank", "i", "my", "we",
  "our", "they", "there", "this", "that", "these", "those", "of", "to", "in", "on", "at", "it", "its", "any", "want",
  "need", "looking", "book", "booking", "when", "where", "which", "who", "from", "about", "price", "prices", "much",
  "many", "trip", "vacation", "package", "packages", "people", "person", "family", "couple", "beach", "tour", "flight",
  "flights", "cost", "available", "availability", "yes", "speak", "english", "tell", "us", "not", "but", "or", "if",
  "so", "am", "be", "been", "get", "go", "going", "also", "just", "like", "some", "more", "than", "then", "here",
  "help", "info", "information", "interested", "days", "nights", "week", "month",
]);

const ES_WORDS = new Set([
  "el", "la", "los", "las", "de", "del", "que", "y", "en", "un", "una", "unos", "unas", "por", "para", "con", "es",
  "son", "soy", "estoy", "esta", "estan", "quiero", "quisiera", "hola", "gracias", "buenas", "buenos", "tardes", "dias",
  "noches", "tu", "te", "se", "lo", "al", "como", "cuanto", "cuantos", "cuando", "donde", "precio", "precios", "viaje",
  "viajes", "favor", "hay", "tienen", "tiene", "si", "pero", "mas", "muy", "mis", "nos", "somos", "mi", "su", "sus",
  "mucho", "informacion", "paquete", "paquetes", "personas", "familia", "pareja", "playa", "vuelo", "vuelos",
  "disponible", "disponibilidad", "puedo", "pueden", "podria", "podrian", "necesito", "busco", "ir",
]);

function wordsOf(text: string): string[] {
  return (
    text
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .match(/[a-z]+/g) ?? []
  );
}

export function looksEnglish(text: string | null | undefined): boolean {
  if (!text) return false;
  const words = wordsOf(text);
  if (words.length < 2) return false;
  let en = 0;
  let es = 0;
  for (const w of words) {
    if (EN_WORDS.has(w)) en++;
    if (ES_WORDS.has(w)) es++;
  }
  return en >= 2 && en >= es * 2;
}
