/**
 * A quién se asigna una conversación cuando el agente la pasa a una persona del equipo: lo decide el CÓDIGO con lo
 * que el negocio configuró, no el modelo. Orden:
 *  1. el cliente nombró a alguien del equipo («con Marta») → esa persona;
 *  2. lo que pidió coincide con la especialidad de UNA sola persona → ella (empate o nada → no se adivina);
 *  3. el asesor principal (dueño), como ya decía el prompt;
 *  4. si no hay dueño en la lista, lo que haya elegido el modelo (si es válido).
 *
 * Módulo puro (sin BD ni red): lo usa el pipeline y las pruebas.
 */

type AssignCandidate = { id: string; name: string; specialty: string | null; isOwner: boolean };

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** «Instalación, Mantenimiento / Soporte técnico» → ["instalacion", "mantenimiento", "soporte tecnico"]. */
function specialtyTerms(specialty: string | null): string[] {
  return (specialty ?? "")
    .split(/[,;/\n·|]| y /i)
    .map(norm)
    .filter((t) => t.length >= 3);
}

/** ¿El texto habla de ese término? Palabra completa; los términos largos aceptan variantes («instalación» ~ «instalador»). */
function termInText(term: string, textWords: string[], textNorm: string): boolean {
  if (term.includes(" ")) return ` ${textNorm} `.includes(` ${term} `);
  if (term.length < 6) return textWords.includes(term);
  const stem = term.slice(0, Math.max(5, term.length - 3));
  return textWords.some((w) => w.length >= stem.length && w.startsWith(stem));
}

export function pickAssignee(input: {
  candidates: AssignCandidate[];
  /** Lo que escribió el cliente, del más nuevo al más viejo. */
  customerTexts: string[];
  /** Lo que eligió el modelo (ya resuelto contra la lista), si es válido. */
  modelChoice?: { id: string } | null;
}): { id: string; name: string } | null {
  const { candidates } = input;
  if (candidates.length === 0) return null;
  const text = norm(input.customerTexts.join(" . "));
  const words = text.split(" ").filter(Boolean);

  // 1. Nombró a alguien (nombre completo, o «con <primer nombre>» si es único).
  const full = candidates.filter((c) => norm(c.name).length >= 3 && ` ${text} `.includes(` ${norm(c.name)} `));
  if (full.length === 1) return pick(full[0]!);
  const first = candidates.filter((c) => {
    const w = norm(c.name).split(" ")[0] ?? "";
    return w.length >= 4 && ` ${text} `.match(new RegExp(` (con|atienda|atiende|atenderme) (el |la |a |de |del )?${w} `)) !== null;
  });
  if (first.length === 1) return pick(first[0]!);

  // 2. Especialidad: gana quien coincide con más términos, solo si es único.
  const scored = candidates
    .map((c) => ({ c, score: specialtyTerms(c.specialty).filter((t) => termInText(t, words, text)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  if (scored.length > 0 && (scored.length === 1 || scored[0]!.score > scored[1]!.score)) return pick(scored[0]!.c);

  // 3. Asesor principal.
  const owner = candidates.find((c) => c.isOwner);
  if (owner) return pick(owner);

  // 4. Lo del modelo, si es de la lista.
  const chosen = input.modelChoice ? candidates.find((c) => c.id === input.modelChoice!.id) : undefined;
  return chosen ? pick(chosen) : null;
}

const pick = (c: AssignCandidate) => ({ id: c.id, name: c.name });
