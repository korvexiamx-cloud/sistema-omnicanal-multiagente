/**
 * Texto → texto "hablable". El mismo mensaje que se lee bien en pantalla se
 * dicta mal en voz: `$1,500.00 MXN` sale como "dólar uno coma quinientos…",
 * los emojis se leen por su nombre o se tragan, y las URL se deletrean. Esto
 * solo se aplica al audio (`synthesizeSpeech`); el texto escrito no se toca.
 *
 * Español de México. Función pura: sin red ni estado.
 */

const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}\u{20E3}]/gu;

/** "1,500" → "1500": sin separador de miles el TTS lo dice como un número. */
function stripThousands(n: string): string {
  return n.replace(/,/g, "");
}

function money(amount: string, cents: string | undefined, unit: string): string {
  const whole = stripThousands(amount);
  const c = cents && cents !== "00" ? ` con ${Number(cents)} centavos` : "";
  return `${whole} ${unit}${c}`;
}

export function toSpokenText(raw: string): string {
  let t = raw;

  // URL y correos: deletrearlos en voz no sirve; el texto escrito ya los trae.
  t = t.replace(/https?:\/\/\S+|www\.\S+/gi, "el enlace que te escribí");
  t = t.replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, "el correo que te escribí");

  // Dinero. `$1,500.00 MXN` / `$ 1,500 pesos` / `US$20` / `$20 USD`.
  const AMOUNT = String.raw`(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?`;
  t = t.replace(
    new RegExp(String.raw`(?:US\$|USD\s?\$?)\s?${AMOUNT}(?:\s?(?:USD|dólares))?`, "gi"),
    (_m, a: string, c?: string) => money(a, c, "dólares")
  );
  t = t.replace(
    new RegExp(String.raw`\$\s?${AMOUNT}\s?(USD|dólares)\b`, "gi"),
    (_m, a: string, c: string | undefined) => money(a, c, "dólares")
  );
  t = t.replace(
    new RegExp(String.raw`\$\s?${AMOUNT}(?:\s?(?:MXN|MN|pesos(?:\s+mexicanos)?))?`, "gi"),
    (_m, a: string, c?: string) => money(a, c, "pesos")
  );
  // "1,500 MXN" sin signo.
  t = t.replace(
    new RegExp(String.raw`${AMOUNT}\s?(?:MXN|MN)\b`, "g"),
    (_m, a: string, c?: string) => money(a, c, "pesos")
  );
  t = t.replace(/\$/g, " pesos ");

  // Miles sueltos: "1,500 mensajes" → "1500 mensajes".
  t = t.replace(/\b\d{1,3}(?:,\d{3})+\b/g, stripThousands);

  // Símbolos con lectura propia.
  t = t.replace(/(\d)\s?%/g, "$1 por ciento").replace(/%/g, " por ciento");
  t = t.replace(/\b24\s?\/\s?7\b/g, "las 24 horas, los 7 días");
  t = t.replace(/\+/g, " más ");
  t = t.replace(/&/g, " y ");
  t = t.replace(/@/g, " arroba ");
  t = t.replace(/\bIA\b/g, "inteligencia artificial");
  t = t.replace(/\bCRM\b/g, "C R M");

  // Emojis y adornos de Markdown/listas.
  t = t.replace(EMOJI, "");
  t = t.replace(/[*_`~#>|]+/g, "");
  t = t.replace(/^\s*[-•·▪●]\s+/gm, "");
  t = t.replace(/[→←↔⇒➜➔✓✔✅]/gu, ", ");
  t = t.replace(/\s\/\s|\//g, " ");

  // Saltos de línea → pausa natural; sin espacios ni puntuación doble.
  t = t.replace(/\s*\n+\s*/g, ". ");
  t = t.replace(/\s{2,}/g, " ");
  t = t.replace(/([.!?¡¿,;:])\s*\.(?=\s|$)/g, "$1");
  t = t.replace(/\s+([.,;:!?])/g, "$1");
  return t.trim();
}
