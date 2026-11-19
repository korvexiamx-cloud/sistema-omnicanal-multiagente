import { RAW_PROMPT_MAX_LENGTH } from "@/lib/agent-limits";
import { parseStagesText, stagesToText, type StageLike, type StageUpdate } from "@/lib/agent-text";
import {
  FIXED_MESSAGES,
  messageTemplate,
  validateRecognizable,
  type FixedMessages,
} from "@/lib/fixed-messages";

/**
 * Exportar / importar el agente: UN archivo de texto con el comportamiento, las instrucciones de TODAS las etapas,
 * los mensajes de seguimiento y los mensajes fijos, para guardarlo, editarlo por fuera y volver a importarlo.
 * Puro (sin red ni React) para probarlo solo. El Conocimiento y las Fuentes tienen su propio «editar como texto».
 *
 *   AGENT-BUNDLE v1
 *   === COMPORTAMIENTO ===     [NOMBRE] [TONO] [LARGO DE RESPUESTA] [USA EMOJIS] [PROMPT]
 *   === ETAPA: NUEVO ===       [INSTRUCCIONES]            (una por etapa)
 *   === AUTOMATIZACIÓN ===     [MENSAJE DE RETARGETING] [MENSAJE DE INACTIVIDAD]
 *   === MENSAJES FIJOS ===     [id-del-mensaje]           (despedida, etc.)
 *
 * Importar es parcial: una sección o un campo que no esté en el archivo no se toca.
 */
const BUNDLE_VERSION_LINE = "AGENT-BUNDLE v1";

type BundleProfile = {
  name: string;
  tone: string | null;
  responseLength: "breve" | "normal" | "detallado";
  useEmojis: boolean;
  rawPrompt: string | null;
  retargetingMessage: string | null;
  inactivityMessage: string | null;
};

export type BundleContext = {
  profile: BundleProfile;
  stages: StageLike[];
  fixedMessages: FixedMessages;
};

const BEHAVIOR_MARKERS = ["NOMBRE", "TONO", "LARGO DE RESPUESTA", "USA EMOJIS", "PROMPT"] as const;
const AUTOMATION_MARKERS = ["MENSAJE DE RETARGETING", "MENSAJE DE INACTIVIDAD"] as const;
const LENGTHS = ["breve", "normal", "detallado"] as const;

const norm = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const yesNo = (b: boolean) => (b ? "sí" : "no");

const exportableFixed = () => FIXED_MESSAGES;

export function exportBundle(ctx: BundleContext): string {
  const p = ctx.profile;
  const behavior = [
    "=== COMPORTAMIENTO ===",
    `[NOMBRE]\n${p.name.trim()}`,
    `[TONO]\n${(p.tone ?? "").trim()}`,
    `[LARGO DE RESPUESTA]\n${p.responseLength}`,
    `[USA EMOJIS]\n${yesNo(p.useEmojis)}`,
    `[PROMPT]\n${(p.rawPrompt ?? "").trim()}`,
  ].join("\n\n");

  const automation = [
    "=== AUTOMATIZACIÓN ===",
    `[MENSAJE DE RETARGETING]\n${(p.retargetingMessage ?? "").trim()}`,
    `[MENSAJE DE INACTIVIDAD]\n${(p.inactivityMessage ?? "").trim()}`,
  ].join("\n\n");

  const fixed = [
    "=== MENSAJES FIJOS ===",
    ...exportableFixed().map((m) => `[${m.id}]\n${messageTemplate(ctx.fixedMessages, m.id).trim()}`),
  ].join("\n\n");

  return [
    BUNDLE_VERSION_LINE,
    "# Edita los textos debajo de cada [MARCADOR]. No cambies los encabezados === ... === ni los [MARCADORES].",
    "# Puedes borrar una sección entera si no quieres tocarla al importar.",
    "",
    behavior,
    "",
    stagesToText(ctx.stages),
    "",
    automation,
    "",
    fixed,
    "",
  ].join("\n");
}

export type BundleChange = { section: string; field: string; before: string; after: string };

export type BundlePlan = {
  profile: Partial<{
    name: string;
    tone: string | null;
    responseLength: BundleProfile["responseLength"];
    useEmojis: boolean;
    rawPrompt: string | null;
    retargetingMessage: string | null;
    inactivityMessage: string | null;
    fixedMessages: FixedMessages;
  }>;
  stageUpdates: StageUpdate[];
  /** Cambios legibles para la vista previa. */
  changes: BundleChange[];
};

type Section = { title: string; header: string; body: string };

function splitSections(text: string): Section[] {
  const re = /^===\s*(.+?)\s*===\s*$/gm;
  const heads = [...text.matchAll(re)];
  return heads.map((h, i) => ({
    title: h[1]!,
    header: h[0],
    body: text.slice(h.index! + h[0].length, heads[i + 1]?.index ?? text.length),
  }));
}

/** Campos `[MARCADOR]` de una sección: marcador (normalizado) → texto. Marcadores desconocidos son error. */
function readMarkers(
  body: string,
  allowed: readonly string[],
  where: string
): { ok: true; values: Map<string, string> } | { ok: false; error: string } {
  const re = /^\[([^\]\n]{1,60})\]\s*$/gm;
  const marks = [...body.matchAll(re)];
  const allow = new Map(allowed.map((a) => [norm(a), a] as const));
  const values = new Map<string, string>();
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i]!;
    const key = allow.get(norm(m[1]!));
    if (!key) {
      return { ok: false, error: `En ${where} hay un marcador desconocido: [${m[1]}]. Permitidos: ${allowed.map((a) => `[${a}]`).join(", ")}.` };
    }
    if (values.has(key)) return { ok: false, error: `En ${where} el marcador [${key}] aparece dos veces.` };
    values.set(key, body.slice(m.index! + m[0].length, marks[i + 1]?.index ?? body.length).trim());
  }
  return { ok: true, values };
}

export function parseBundle(text: string, ctx: BundleContext): { ok: true; plan: BundlePlan } | { ok: false; errors: string[] } {
  const src = text.replace(/\r\n/g, "\n");
  if (!/^\s*AGENT-BUNDLE\s+v\d+/i.test(src)) {
    return { ok: false, errors: [`El archivo debe empezar con «${BUNDLE_VERSION_LINE}» (usa un archivo exportado desde aquí).`] };
  }
  if (!/^\s*AGENT-BUNDLE\s+v1\b/i.test(src)) {
    return { ok: false, errors: ["Esta versión del archivo no es compatible; exporta uno nuevo e inténtalo de nuevo."] };
  }

  const sections = splitSections(src);
  if (sections.length === 0) return { ok: false, errors: ["No encontré ninguna sección (=== COMPORTAMIENTO ===, === ETAPA: … ===, …)."] };

  const errors: string[] = [];
  const plan: BundlePlan = { profile: {}, stageUpdates: [], changes: [] };
  const change = (section: string, field: string, before: string, after: string) =>
    plan.changes.push({ section, field, before, after });

  const seen = new Set<string>();
  const stageChunks: string[] = [];

  for (const s of sections) {
    const title = norm(s.title);
    if (title.startsWith("etapa:")) {
      stageChunks.push(s.header + s.body);
      continue;
    }
    if (seen.has(title)) {
      errors.push(`La sección «${s.title}» aparece dos veces.`);
      continue;
    }
    seen.add(title);

    if (title === "comportamiento") {
      const r = readMarkers(s.body, BEHAVIOR_MARKERS, "COMPORTAMIENTO");
      if (!r.ok) {
        errors.push(r.error);
        continue;
      }
      const v = r.values;
      const p = ctx.profile;
      const name = v.get("NOMBRE");
      if (name !== undefined) {
        if (!name) errors.push("NOMBRE no puede quedar vacío.");
        else if (name.length > 60) errors.push(`NOMBRE tiene ${name.length} caracteres (máximo 60).`);
        else if (name !== p.name.trim()) {
          plan.profile.name = name;
          change("Comportamiento", "Nombre", p.name, name);
        }
      }
      const tone = v.get("TONO");
      if (tone !== undefined) {
        if (tone.length > 2000) errors.push(`TONO tiene ${tone.length} caracteres (máximo 2,000).`);
        else if (tone !== (p.tone ?? "").trim()) {
          plan.profile.tone = tone || null;
          change("Comportamiento", "Tono", p.tone ?? "", tone);
        }
      }
      const len = v.get("LARGO DE RESPUESTA");
      if (len !== undefined) {
        const l = norm(len) as (typeof LENGTHS)[number];
        if (!LENGTHS.includes(l)) errors.push(`LARGO DE RESPUESTA debe ser: ${LENGTHS.join(", ")}.`);
        else if (l !== p.responseLength) {
          plan.profile.responseLength = l;
          change("Comportamiento", "Largo de respuesta", p.responseLength, l);
        }
      }
      const emo = v.get("USA EMOJIS");
      if (emo !== undefined) {
        const e = norm(emo);
        if (!["si", "no"].includes(e)) errors.push("USA EMOJIS debe ser «sí» o «no».");
        else if ((e === "si") !== p.useEmojis) {
          plan.profile.useEmojis = e === "si";
          change("Comportamiento", "Usa emojis", yesNo(p.useEmojis), e === "si" ? "sí" : "no");
        }
      }
      const prompt = v.get("PROMPT");
      if (prompt !== undefined) {
        if (prompt.length > RAW_PROMPT_MAX_LENGTH) {
          errors.push(`PROMPT tiene ${prompt.length.toLocaleString("es-MX")} caracteres (máximo ${RAW_PROMPT_MAX_LENGTH.toLocaleString("es-MX")}).`);
        } else if (prompt !== (p.rawPrompt ?? "").trim()) {
          plan.profile.rawPrompt = prompt || null;
          change("Comportamiento", "Prompt", p.rawPrompt ?? "", prompt);
        }
      }
    } else if (title === "automatizacion") {
      const r = readMarkers(s.body, AUTOMATION_MARKERS, "AUTOMATIZACIÓN");
      if (!r.ok) {
        errors.push(r.error);
        continue;
      }
      const p = ctx.profile;
      const pairs: [string, "retargetingMessage" | "inactivityMessage", string][] = [
        ["MENSAJE DE RETARGETING", "retargetingMessage", "Mensaje de retargeting"],
        ["MENSAJE DE INACTIVIDAD", "inactivityMessage", "Mensaje de inactividad"],
      ];
      for (const [marker, field, label] of pairs) {
        const val = r.values.get(marker);
        if (val === undefined) continue;
        if (val.length > 1000) errors.push(`${marker} tiene ${val.length} caracteres (máximo 1,000).`);
        else if (val !== (p[field] ?? "").trim()) {
          plan.profile[field] = val || null;
          change("Automatización", label, p[field] ?? "", val);
        }
      }
    } else if (title === "mensajes fijos") {
      const ids = exportableFixed().map((m) => m.id as string);
      const r = readMarkers(s.body, ids, "MENSAJES FIJOS");
      if (!r.ok) {
        errors.push(r.error);
        continue;
      }
      const next: FixedMessages = { ...ctx.fixedMessages };
      let touched = false;
      for (const def of exportableFixed()) {
        const val = r.values.get(def.id);
        if (val === undefined) continue;
        if (val.length > 600) {
          errors.push(`El mensaje [${def.id}] tiene ${val.length} caracteres (máximo 600).`);
          continue;
        }
        const problem = validateRecognizable(def.id, val);
        if (problem) {
          errors.push(`El mensaje [${def.id}]: ${problem}`);
          continue;
        }
        const current = messageTemplate(ctx.fixedMessages, def.id).trim();
        if (val === current) continue;
        touched = true;
        // Igual al texto de siempre = se quita el propio (vuelve al predeterminado).
        if (!val || val === def.default.trim()) delete next[def.id];
        else next[def.id] = val;
        change("Mensajes fijos", def.label, current, val || def.default);
      }
      if (touched) plan.profile.fixedMessages = next;
    } else {
      errors.push(`La sección «${s.title}» no se reconoce (permitidas: COMPORTAMIENTO, ETAPA: …, AUTOMATIZACIÓN, MENSAJES FIJOS).`);
    }
  }

  if (stageChunks.length > 0) {
    const r = parseStagesText(stageChunks.join("\n\n"), ctx.stages);
    if (!r.ok) errors.push(r.error);
    else {
      plan.stageUpdates = r.updates;
      for (const u of r.updates) {
        const cur = ctx.stages.find((s) => s.id === u.stageId);
        change(`Etapa ${u.stageName}`, "Instrucciones", cur?.agentInstructions ?? "", u.value ?? "");
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, plan };
}

/** Resumen corto para la vista previa: «+120 / −80 caracteres». */
export function describeChange(c: BundleChange): string {
  if (!c.before.trim()) return `nuevo (${c.after.length.toLocaleString("es-MX")} caracteres)`;
  if (!c.after.trim()) return "se vacía";
  const diff = c.after.length - c.before.length;
  return `${c.before.length.toLocaleString("es-MX")} → ${c.after.length.toLocaleString("es-MX")} caracteres (${diff >= 0 ? "+" : "−"}${Math.abs(diff).toLocaleString("es-MX")})`;
}
