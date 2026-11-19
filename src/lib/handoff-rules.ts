import { z } from "zod";

/**
 * Reglas de TRASPASO A UNA PERSONA configurables por negocio (Agente → Automatización).
 *
 * El negocio escribe qué dice el cliente que debe pasar la conversación a una persona del equipo («lo quiero»,
 * «quiero un descuento», «a mi medida»…) y, si quiere, el aviso fijo que se le manda. Lo decide el CÓDIGO antes de
 * llamar al modelo: no depende de que la IA «se acuerde» de escalar. El núcleo no trae frases de ningún giro: las
 * reglas nacen vacías y el negocio las agrega (o parte de una plantilla neutra).
 *
 * Parte PURA (sin base de datos ni red): se prueba en `tests/unit/handoff-rules.test.ts`.
 */

export const MAX_HANDOFF_RULES = 20;
export const MAX_RULE_PHRASES = 40;
export const MAX_RULE_MESSAGE = 600;

export const handoffRuleSchema = z.object({
  id: z.string().trim().min(1).max(40),
  /** Nombre corto para reconocerla en la lista («Quiere comprar», «Pide descuento»…). */
  name: z.string().trim().min(1).max(80),
  /** Frases del cliente que la disparan. Sin acentos ni mayúsculas importa poco: se comparan normalizadas. */
  phrases: z.array(z.string().trim().min(2).max(120)).min(1).max(MAX_RULE_PHRASES),
  /** Aviso que se le manda al cliente al pasarlo. Vacío = el aviso de siempre del sistema. */
  message: z.string().trim().max(MAX_RULE_MESSAGE).default(""),
  enabled: z.boolean().default(true),
});

export type HandoffRule = z.infer<typeof handoffRuleSchema>;

export const handoffRulesSchema = z.array(handoffRuleSchema).max(MAX_HANDOFF_RULES);

/** Lee lo guardado: lo que no cumple el esquema se descarta regla por regla, nunca tumba a las demás. */
export function parseHandoffRules(raw: unknown): HandoffRule[] {
  if (!Array.isArray(raw)) return [];
  const out: HandoffRule[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const r = handoffRuleSchema.safeParse(item);
    if (!r.success || seen.has(r.data.id)) continue;
    seen.add(r.data.id);
    out.push(r.data);
    if (out.length >= MAX_HANDOFF_RULES) break;
  }
  return out;
}

/** Minúsculas, sin acentos, sin signos: «¡Lo quiero!» → «lo quiero». */
export function normalizeForMatch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** «no lo quiero», «ya no necesito descuento»: quien niega no está pidiendo eso. */
const NEGATORS = new Set(["no", "nunca", "tampoco", "jamas", "sin", "ni"]);
const NEGATION_WINDOW = 3;

function phraseHits(haystackTokens: string[], phraseTokens: string[]): boolean {
  if (phraseTokens.length === 0) return false;
  for (let i = 0; i + phraseTokens.length <= haystackTokens.length; i++) {
    let ok = true;
    for (let j = 0; j < phraseTokens.length; j++) {
      if (haystackTokens[i + j] !== phraseTokens[j]) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    // ¿Una negación justo antes (hasta 3 palabras) en la misma cláusula?
    const from = Math.max(0, i - NEGATION_WINDOW);
    const before = haystackTokens.slice(from, i);
    if (before.some((t) => NEGATORS.has(t))) continue;
    return true;
  }
  return false;
}

/**
 * La primera regla ACTIVA cuya frase aparece en el mensaje del cliente (palabras completas, sin importar acentos ni
 * mayúsculas, y sin negación inmediata). El orden de la lista es la prioridad.
 */
export function matchHandoffRule(text: string, rules: readonly HandoffRule[]): HandoffRule | null {
  if (!text || rules.length === 0) return null;
  // Por cláusula: «no quiero descuento, pero lo quiero» sí pide comprar.
  const clauses = text.split(/[.,;!?¿¡\n]|\bpero\b/i).map(normalizeForMatch).filter(Boolean);
  for (const rule of rules) {
    if (!rule.enabled) continue;
    const phrases = rule.phrases.map(normalizeForMatch).filter(Boolean);
    for (const clause of clauses) {
      const tokens = clause.split(" ");
      if (phrases.some((p) => phraseHits(tokens, p.split(" ")))) return rule;
    }
  }
  return null;
}

/**
 * Plantillas NEUTRALES para partir (el negocio las ajusta a como hablan sus clientes). No traen vocabulario de ningún
 * giro: son los motivos universales por los que una conversación necesita a una persona.
 */
export const HANDOFF_RULE_TEMPLATES: { id: string; name: string; phrases: string[]; message: string }[] = [
  {
    id: "buy",
    name: "Quiere comprar o apartar",
    phrases: ["lo quiero", "la quiero", "quiero comprarlo", "quiero apartarlo", "apartamelo", "como le hago para pagar"],
    message: "",
  },
  {
    id: "discount",
    name: "Pide descuento o promoción",
    phrases: ["descuento", "promocion", "me hacen precio", "mejor precio", "rebaja"],
    message: "",
  },
  {
    id: "custom",
    name: "Quiere algo a su medida",
    phrases: ["a mi medida", "personalizado", "personalizada", "algo diferente", "otras fechas"],
    message: "",
  },
  {
    id: "complaint",
    name: "Reclamo o molestia",
    phrases: ["queja", "reclamo", "estoy molesto", "estoy molesta", "pesimo servicio", "mal servicio"],
    message: "",
  },
];
