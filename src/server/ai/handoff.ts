/**
 * Patrón de RESPALDO de intención de escalado (FR-022). Se evalúa sobre el mensaje del cliente ANTES del LLM: si
 * matchea, el handoff ocurre aunque el modelo no lo detecte. Exige un verbo de contacto cerca de una PERSONA
 * (asesor, humano, gerente, dueño, encargado…): "somos 4 personas" NO matchea (test unitario). Una negación
 * ("no quiero hablar con un asesor") tampoco, y «un asesor» suelto ya no basta ("necesito un asesor financiero").
 */
const WHO = "(?:asesor(?:a)?|humano|humana|persona|alguien|ejecutiv[oa]|gerente|due[ñn][oa]|encargad[oa]|supervisor(?:a)?|representante|agente humano)";
// Incluye el imperativo («hablen con el gerente», «llamen al encargado»): así lo pide quien ya está molesto.
const CONTACT_VERB = "(?:hablar|hablarle|hablen|hable|hablenme|hablame|llamar|llamen|llame|llamenme|llamame|comunicar|comunicarme|comunicarnos|comuniquen|comuniquenme|contactar|contactarme|pasar|pasame|pasas|pasen|pasarme|conectar|conectame|atienda|atienda)";

const HANDOFF_BACKUP_REGEX = new RegExp(
  `${CONTACT_VERB}[\\s\\S]{0,40}?\\b${WHO}\\b|\\b(?:quiero|necesito|prefiero|requiero|busco)\\s+(?:a\\s+)?(?:un|una)\\s+(?:asesor|asesora|humano|ejecutivo|ejecutiva)\\b(?!\\s+(?:fiscal|financier|legal|contable|inmobiliari|de\\s))|atenci[oó]n humana`,
  "i"
);

/** «no quiero / no necesito (hablar con)…», «sin hablar con…»: la persona NO pide un humano. */
const NEGATION =
  /\b(?:no|nunca|tampoco)\s+(?:\w+\s+){0,2}(?:quiero|necesito|deseo|requiero|hace falta|me\s+pases|me\s+pasen|me\s+comuniques|me\s+contactes|hay necesidad)\b|\bsin\s+(?:hablar|comunicar|que\s+me\s+pasen)\b/i;

export function matchesHandoffIntent(text: string): boolean {
  // Por cláusula: «no necesito nada, pero quiero hablar con un asesor» sí pide a una persona.
  // Sin acentos: «pásame», «atención»… se leen igual que sin ellos.
  const plain = text.normalize("NFD").replace(/[̀-ͯ]/g, "");
  return plain
    .split(/[.,;!?¿¡\n]|\bpero\b/i)
    .some((clause) => HANDOFF_BACKUP_REGEX.test(clause) && !NEGATION.test(clause));
}
