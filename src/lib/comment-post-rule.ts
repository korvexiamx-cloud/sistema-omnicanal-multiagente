/**
 * Regla de respuesta por publicación (PURA y probada): qué se publica y qué se manda por privado a quien comenta en
 * UNA publicación concreta. Cada campo de la regla en null = «igual que lo general» (Comentarios → Configuración).
 */
import {
  AI_REPLY_PROMPT_MAX_LENGTH,
  AUTO_DM_KEYWORDS_MAX_LENGTH,
  AUTO_DM_MAX_LENGTH,
  PUBLIC_REPLY_TEXT_MAX_LENGTH,
} from "@/lib/comments";

type PublicMode = "off" | "ia" | "fijo";
type DmMode = "off" | "fijo" | "ia";

export type PostRule = {
  publicReplyMode: PublicMode | null;
  publicReplyText: string | null;
  aiReplyPrompt: string | null;
  autoDmMode: DmMode | null;
  autoDmText: string | null;
  /** Palabras (coma) que disparan las respuestas solo en esta publicación; null = todo comentario. */
  keywords: string | null;
};

type GeneralSettings = {
  publicReplyMode: PublicMode;
  publicReplyText: string | null;
  aiReplyPrompt: string | null;
  autoDmEnabled: boolean;
  autoDmMode: "fijo" | "ia";
  autoDmText: string | null;
};

export type EffectiveBehavior = {
  publicMode: PublicMode;
  publicText: string | null;
  aiPrompt: string | null;
  dmEnabled: boolean;
  dmMode: "fijo" | "ia";
  dmText: string | null;
  /** La publicación tiene reglas propias: las palabras clave generales ya no filtran (la regla es explícita). */
  hasRule: boolean;
  /** Palabras de ESTA publicación (null = todo comentario de ella). Quien no las escriba no recibe nada. */
  postKeywords: string | null;
};

const clean = (v: string | null | undefined) => v?.trim() || null;

/** Mezcla lo general con la regla de la publicación (la regla gana campo por campo). */
export function resolvePostBehavior(general: GeneralSettings, rule: PostRule | null): EffectiveBehavior {
  const dmRule = rule?.autoDmMode ?? null;
  return {
    publicMode: rule?.publicReplyMode ?? general.publicReplyMode,
    publicText: rule?.publicReplyMode === "fijo" ? clean(rule.publicReplyText) : clean(general.publicReplyText),
    aiPrompt: clean(rule?.aiReplyPrompt) ?? clean(general.aiReplyPrompt),
    dmEnabled: dmRule === null ? general.autoDmEnabled : dmRule !== "off",
    dmMode: dmRule === "ia" ? "ia" : dmRule === "fijo" ? "fijo" : general.autoDmMode,
    dmText: dmRule === "fijo" ? clean(rule?.autoDmText) : clean(general.autoDmText),
    hasRule: rule !== null && Object.values(rule).some((v) => v !== null),
    postKeywords: clean(rule?.keywords),
  };
}

/** ¿La regla no cambia nada? (todo en «igual que lo general»): entonces se borra en vez de guardarla vacía. */
export function isEmptyRule(r: PostRule): boolean {
  return Object.values(r).every((v) => v === null || v === "");
}

/** Normaliza lo que llega de la pantalla: recorta, vacío = null y respeta los largos máximos. */
export function normalizeRule(r: Partial<PostRule>): PostRule {
  return {
    publicReplyMode: r.publicReplyMode ?? null,
    publicReplyText: clean(r.publicReplyText)?.slice(0, PUBLIC_REPLY_TEXT_MAX_LENGTH) ?? null,
    aiReplyPrompt: clean(r.aiReplyPrompt)?.slice(0, AI_REPLY_PROMPT_MAX_LENGTH) ?? null,
    autoDmMode: r.autoDmMode ?? null,
    autoDmText: clean(r.autoDmText)?.slice(0, AUTO_DM_MAX_LENGTH) ?? null,
    keywords: clean(r.keywords)?.slice(0, AUTO_DM_KEYWORDS_MAX_LENGTH) ?? null,
  };
}
