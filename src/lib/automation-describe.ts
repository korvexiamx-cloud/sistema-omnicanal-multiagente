import { CHANNEL_LABEL } from "@/lib/channels";
import {
  TRIGGER_LABEL,
  type FlowCondition,
  type FlowStep,
  type FlowStepType,
  type FlowTrigger,
} from "@/lib/automation-flows";

/**
 * Frases en español claro para lo que hace un flujo o una macro: lo usan las tarjetas del editor visual y el resumen
 * de arriba («Cuando llega un mensaje…, entonces: manda un mensaje → pone una etiqueta»). Parte PURA y probada.
 * `Names` traduce los ids guardados (etiqueta, etapa, artículo…) a lo que la persona ve.
 */

export type Names = {
  tags: Record<string, string>;
  stages: Record<string, string>;
  catalog: Record<string, string>;
  locations: Record<string, string>;
  profiles: Record<string, string>;
  members: Record<string, string>;
};

const q = (s: string) => `«${s}»`;
const trunc = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const lowerFirst = (s: string) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);

const DAY_SHORT = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const PRIORITY: Record<string, string> = { baja: "prioridad baja", media: "prioridad media", alta: "prioridad alta", urgente: "urgente" };

export function formatMinutes(m: number): string {
  if (m % 1440 === 0) {
    const d = m / 1440;
    return `${d} ${d === 1 ? "día" : "días"}`;
  }
  if (m % 60 === 0) {
    const h = m / 60;
    return `${h} ${h === 1 ? "hora" : "horas"}`;
  }
  return `${m} ${m === 1 ? "minuto" : "minutos"}`;
}

function daysText(days: number[]): string {
  if (days.length === 0) return "ningún día";
  const sorted = [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)); // lunes primero
  const weekdays = [1, 2, 3, 4, 5];
  if (sorted.length === 5 && weekdays.every((d) => sorted.includes(d))) return "lunes a viernes";
  if (sorted.length === 7) return "todos los días";
  return sorted.map((d) => DAY_SHORT[d]).join(", ");
}

export function describeCondition(c: FlowCondition, n: Names): string {
  const no = Boolean(c.not);
  switch (c.type) {
    case "text_contains": {
      const words = c.words.filter((w) => w.trim());
      if (words.length === 0) return "el mensaje dice… (falta elegir palabras)";
      return `el mensaje ${no ? "NO dice" : "dice"} ${words.map(q).join(" o ")}`;
    }
    case "channel_is": {
      if (c.channels.length === 0) return "el canal es… (falta elegir)";
      return `${no ? "NO llegó" : "llegó"} por ${c.channels.map((ch) => CHANNEL_LABEL[ch]).join(" o ")}`;
    }
    case "first_message":
      return no ? "no es su primer mensaje" : "es su primer mensaje";
    case "stage_is": {
      if (c.stageIds.length === 0) return "su trato está en… (falta elegir etapa)";
      const names = c.stageIds.map((id) => q(n.stages[id] ?? "etapa borrada")).join(" o ");
      return `su trato ${no ? "NO está" : "está"} en ${names}`;
    }
    case "has_tag": {
      if (!c.tagId) return "tiene la etiqueta… (falta elegir)";
      return `${no ? "NO tiene" : "tiene"} la etiqueta ${q(n.tags[c.tagId] ?? "etiqueta borrada")}`;
    }
    case "ai_enabled":
      return no ? "la IA NO está atendiendo el chat" : "la IA está atendiendo el chat";
    case "assigned":
      return no ? "el chat está sin asignar" : "el chat tiene a alguien asignado";
    case "schedule":
      return `${no ? "es FUERA de" : "es"} ${daysText(c.days)}, de ${c.from} a ${c.to}`;
    case "customer_replied":
      return no ? "el cliente no ha contestado" : "el cliente ya contestó";
  }
}

export function describeConditions(list: FlowCondition[], n: Names): string {
  if (list.length === 0) return "";
  return list.map((c) => describeCondition(c, n)).join(" y ");
}

/** Qué hace un paso, con los nombres reales (o qué le falta). */
export function describeStep(s: FlowStep, n: Names): string {
  switch (s.type) {
    case "send_text":
      return s.text.trim() ? `“${trunc(s.text.trim().replace(/\s+/g, " "), 90)}”` : "Falta escribir el mensaje";
    case "send_catalog":
      return s.itemId ? q(n.catalog[s.itemId] ?? "artículo borrado") : "Falta elegir el artículo";
    case "send_location":
      return s.locationId ? q(n.locations[s.locationId] ?? "ubicación borrada") : "Falta elegir la ubicación";
    case "send_profile":
      return s.userId ? q(n.profiles[s.userId] ?? "perfil no disponible") : "Falta elegir a la persona";
    case "add_tag":
      return s.tagId ? `Etiqueta ${q(n.tags[s.tagId] ?? "etiqueta borrada")}` : "Falta elegir la etiqueta";
    case "remove_tag":
      return s.tagId ? `Quita ${q(n.tags[s.tagId] ?? "etiqueta borrada")}` : "Falta elegir la etiqueta";
    case "move_stage":
      return s.stageId ? `Pasa a ${q(n.stages[s.stageId] ?? "etapa borrada")}` : "Falta elegir la etapa";
    case "assign":
      return s.userId ? `A ${n.members[s.userId] ?? "alguien que ya no está"}` : "Lo deja sin asignar";
    case "create_task": {
      if (!s.title.trim()) return "Falta el título de la tarea";
      const due = s.dueInHours === undefined ? "" : ` · en ${formatMinutes(s.dueInHours * 60)}`;
      return `${q(trunc(s.title.trim(), 60))} · ${PRIORITY[s.priority] ?? s.priority}${due}`;
    }
    case "set_ai":
      return s.enabled ? "Enciende la IA en este chat" : "Apaga la IA: atiende una persona";
    case "notify_owner":
      return s.text.trim() ? `“${trunc(s.text.trim(), 80)}”` : "Falta escribir el aviso";
    case "wait":
      return `Espera ${formatMinutes(s.minutes)} y sigue`;
    case "only_if":
      return s.conditions.length
        ? `Sigue solo si ${describeConditions(s.conditions, n)}; si no, termina`
        : "Falta elegir la condición";
    case "branch":
      return s.conditions.length ? `Si ${describeConditions(s.conditions, n)}` : "Falta elegir la condición";
  }
}

/** Verbo corto para el resumen de una línea. */
const STEP_VERB: Record<FlowStepType, string> = {
  send_text: "manda un mensaje",
  send_catalog: "manda un artículo",
  send_location: "manda una ubicación",
  send_profile: "manda un perfil",
  add_tag: "pone una etiqueta",
  remove_tag: "quita una etiqueta",
  move_stage: "mueve de etapa",
  assign: "asigna el chat",
  create_task: "crea una tarea",
  set_ai: "cambia la IA",
  notify_owner: "avisa al dueño",
  wait: "espera",
  only_if: "sigue solo si…",
  branch: "decide según una condición",
};

export function describeTrigger(t: FlowTrigger, n: Names): string {
  if (t.type === "no_reply") return `El cliente no contesta en ${formatMinutes(t.hours * 60)}`;
  if (t.type === "stage_changed" && t.stageId) {
    const name = n.stages[t.stageId];
    return name ? `Un trato pasa a ${q(name)}` : TRIGGER_LABEL.stage_changed;
  }
  return TRIGGER_LABEL[t.type];
}

/** «Cuando llega un mensaje y el mensaje dice «precio», entonces: pone una etiqueta → crea una tarea.» */
export function flowSentence(
  trigger: FlowTrigger,
  conditions: FlowCondition[],
  steps: FlowStep[],
  n: Names
): string {
  const when = lowerFirst(describeTrigger(trigger, n));
  const cond = conditions.length ? `, y ${describeConditions(conditions, n)}` : "";
  if (steps.length === 0) return `Cuando ${when}${cond}: todavía no hace nada.`;
  const verbs = steps.map((s) => STEP_VERB[s.type]).join(" → ");
  return `Cuando ${when}${cond}, entonces: ${verbs}.`;
}
