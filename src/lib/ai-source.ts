/**
 * ¿De quién es la llave con que corre la IA y la voz de un negocio? Parte PURA y probada: nada aquí toca la base ni la red.
 *
 * - `null` (negocios de siempre): sin cambios. La key del negocio si la hay; si no, la de la instancia.
 * - `pendiente` (negocios de autoservicio recién activados): no hay IA ni voz hasta que el cliente elija. NUNCA se cae
 *   en silencio a la llave del operador.
 * - `own`: solo la llave del propio cliente. Jamás cae a la del operador.
 * - `crm`: la llave que el operador cargó o, si no hay, la de la instancia; se cobra aparte con el multiplicador. La prueba
 *   de autoservicio NO regala consumo: quien no tiene plan ni llave propia elige, y la IA del operador se cobra aparte.
 */

import { getOperator } from "@/lib/operator";

export type KeySource = "pendiente" | "own" | "operator";

export const KEY_SOURCES: readonly KeySource[] = ["pendiente", "own", "operator"];

export function isKeySource(v: unknown): v is KeySource {
  return v === "pendiente" || v === "own" || v === "operator";
}

type ProvidedBy = "client" | "operator";

export type AiKeyDecision = {
  /** `org` = la key guardada del negocio; `instance` = la de la instancia; `none` = sin IA. */
  use: "org" | "instance" | "none";
  reason?: "pending" | "own_missing" | "no_key";
};

export function decideAiKey(i: {
  source: KeySource | null;
  orgKey: { providedBy: ProvidedBy } | null;
  hasInstanceKey: boolean;
}): AiKeyDecision {
  switch (i.source) {
    case null:
      if (i.orgKey) return { use: "org" };
      return i.hasInstanceKey ? { use: "instance" } : { use: "none", reason: "no_key" };
    case "pendiente":
      return { use: "none", reason: "pending" };
    case "own":
      return i.orgKey?.providedBy === "client" ? { use: "org" } : { use: "none", reason: "own_missing" };
    case "operator":
      if (i.orgKey?.providedBy === "operator") return { use: "org" };
      return i.hasInstanceKey ? { use: "instance" } : { use: "none", reason: "no_key" };
  }
}

export type VoiceKeyDecision = {
  /** `ai_key` = la key de IA del negocio (solo OpenAI transcribe); `own_audio` = su key de audio; `instance` = `AUDIO_API_KEY`. */
  use: "ai_key" | "own_audio" | "instance" | "none";
  reason?: "pending" | "own_missing" | "no_key";
};

export function decideVoiceKey(i: {
  source: KeySource | null;
  /** Key de IA del negocio si su proveedor es OpenAI (la única que transcribe y habla). */
  aiKeyOpenai: { providedBy: ProvidedBy } | null;
  ownAudioKey: boolean;
  hasInstanceKey: boolean;
}): VoiceKeyDecision {
  switch (i.source) {
    case null:
      if (i.aiKeyOpenai) return { use: "ai_key" };
      if (i.ownAudioKey) return { use: "own_audio" };
      return i.hasInstanceKey ? { use: "instance" } : { use: "none", reason: "no_key" };
    case "pendiente":
      return { use: "none", reason: "pending" };
    case "own":
      if (i.aiKeyOpenai?.providedBy === "client") return { use: "ai_key" };
      if (i.ownAudioKey) return { use: "own_audio" };
      return { use: "none", reason: "own_missing" };
    case "operator":
      if (i.aiKeyOpenai?.providedBy === "operator") return { use: "ai_key" };
      return i.hasInstanceKey ? { use: "instance" } : { use: "none", reason: "no_key" };
  }
}

/** Texto para el cliente según por qué no hay IA. */
export function noAiMessage(reason: AiKeyDecision["reason"] | undefined): string | null {
  switch (reason) {
    case "pending":
      return `Elige quién paga la IA para activar tu agente: tu propia llave o la de ${getOperator().name}.`;
    case "own_missing":
      return "Elegiste usar tu propia llave, pero todavía no la has cargado (o se quitó).";
    case "no_key":
      return "Todavía no hay una llave de IA disponible para tu negocio.";
    default:
      return null;
  }
}
