/**
 * «Agregar al conocimiento» desde el Laboratorio: la IA propone una pregunta y
 * respuesta; aquí se decide si ya existe una igual para ACTUALIZARLA en vez de
 * duplicarla (dos respuestas distintas a la misma pregunta confunden al agente).
 */

export function normalizeQuestion(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function findSameQuestion<T extends { question: string | null }>(
  entries: T[],
  question: string
): T | null {
  const target = normalizeQuestion(question);
  if (!target) return null;
  return entries.find((e) => normalizeQuestion(e.question ?? "") === target) ?? null;
}
