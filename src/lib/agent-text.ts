/**
 * Edición "como texto" de la pestaña Etapas del agente: el
 * mismo contenido de las casillas, en un solo texto que se puede copiar y
 * pegar, y de vuelta. Puro (sin red ni React) para testearlo solo.
 */

const STAGE_LIMITS = { instructions: 2000, retargeting: 1000, followup: 1000 } as const;

// ───────────────────────── Etapas ─────────────────────────

export type StageLike = {
  id: string;
  name: string;
  kind: string;
  agentInstructions: string | null;
  retargetingMessage: string | null;
  inactivityMessage: string | null;
};

type StageField = "agentInstructions" | "retargetingMessage" | "inactivityMessage";

const STAGE_MARKERS: { marker: string; field: StageField; max: number; label: string }[] = [
  { marker: "INSTRUCCIONES", field: "agentInstructions", max: STAGE_LIMITS.instructions, label: "instrucciones" },
 // Retargeting y seguimiento por inactividad ya no se escriben por etapa: son reglas generales de Automatización.
];

export function stagesToText(stages: StageLike[]): string {
  return stages
    .map((s) => {
      const markers = s.kind === "open" ? STAGE_MARKERS : STAGE_MARKERS.slice(0, 1);
      const body = markers.map((m) => `[${m.marker}]\n${(s[m.field] ?? "").trim()}`).join("\n\n");
      return `=== ETAPA: ${s.name} ===\n${body}`;
    })
    .join("\n\n");
}

const norm = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

export type StageUpdate = { stageId: string; stageName: string; field: StageField; value: string | null };

export function parseStagesText(
  text: string,
  stages: StageLike[]
): { ok: true; updates: StageUpdate[] } | { ok: false; error: string } {
  const headerRe = /^===\s*ETAPA:\s*(.+?)\s*===\s*$/gm;
  const heads = [...text.matchAll(headerRe)];
  if (heads.length === 0) {
    return { ok: false, error: 'No encontré ninguna etapa. Cada una empieza con "=== ETAPA: Nombre ===".' };
  }
  const updates: StageUpdate[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < heads.length; i++) {
    const h = heads[i]!;
    const name = h[1]!;
    const stage = stages.find((s) => norm(s.name) === norm(name));
    if (!stage) {
      return {
        ok: false,
        error: `La etapa "${name}" no existe. Las etapas se crean en Pipeline → Gestionar etapas: ${stages.map((s) => s.name).join(", ")}.`,
      };
    }
    if (seen.has(stage.id)) return { ok: false, error: `La etapa "${stage.name}" aparece dos veces.` };
    seen.add(stage.id);

    const chunk = text.slice(h.index! + h[0].length, heads[i + 1]?.index ?? text.length);
    const allowed = stage.kind === "open" ? STAGE_MARKERS : STAGE_MARKERS.slice(0, 1);
    const markerRe = /^\[(INSTRUCCIONES)\]\s*$/gm;
    const marks = [...chunk.matchAll(markerRe)];
    for (let j = 0; j < marks.length; j++) {
      const m = marks[j]!;
      const def = STAGE_MARKERS.find((d) => d.marker === m[1])!;
      if (!allowed.includes(def)) {
        return { ok: false, error: `La etapa "${stage.name}" (ganado/perdido) no admite [${def.marker}].` };
      }
      const value = chunk.slice(m.index! + m[0].length, marks[j + 1]?.index ?? chunk.length).trim();
      if (value.length > def.max) {
        return {
          ok: false,
          error: `En "${stage.name}", ${def.label} tiene ${value.length} caracteres (máximo ${def.max}).`,
        };
      }
      if (value !== (stage[def.field] ?? "").trim()) {
        updates.push({ stageId: stage.id, stageName: stage.name, field: def.field, value: value || null });
      }
    }
  }
  return { ok: true, updates };
}
