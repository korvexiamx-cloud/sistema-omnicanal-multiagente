import { z } from "zod";
import { attachmentsSchema, parseAttachments, type Attachment } from "@/lib/message-attachments";

/**
 * Mensajes fijos del agente que escribe el CÓDIGO (no el modelo) y que cada negocio puede cambiar:
 * la despedida de quien pide no recibir más mensajes y los textos de cancelar y reagendar una cita.
 *
 * Vacío = el texto de siempre. Algunos llevan {variables} que el sistema rellena con datos reales de la cita.
 * Módulo puro (sin BD ni red): lo usan el pipeline, la API, la pantalla y las pruebas.
 */

export type FixedMessageId =
  | "farewell"
  | "cancel_confirm"
  | "cancel_kept"
  | "reschedule_intro"
  | "reschedule_declined"
  | "payment_link_intro";

type FixedMessageDef = {
  id: FixedMessageId;
  label: string;
  hint: string;
  variables: string[];
  default: string;
};

export const FIXED_MESSAGES: FixedMessageDef[] = [
  {
    id: "farewell",
    label: "Despedida cuando piden no recibir más mensajes",
    hint: "Se manda cuando el cliente escribe «ya no me escriban» o similar. Después el agente no vuelve a escribirle.",
    variables: [],
    default: "Entendido, no te volveremos a escribir. Gracias por tu tiempo y que tengas un excelente día.",
  },
  {
    id: "cancel_confirm",
    label: "Confirmar antes de cancelar una cita",
    hint: "Se manda cuando el cliente quiere cancelar. Solo cancela si responde que sí.",
    variables: ["cita"],
    default:
      "Entiendo. ¿Confirmas que quieres cancelar tu cita {cita}? Responde «sí» para cancelarla, o dime si prefieres moverla a otro horario.",
  },
  {
    id: "cancel_kept",
    label: "El cliente se arrepiente de cancelar",
    hint: "Se manda cuando responde que no quiere cancelar.",
    variables: ["cita"],
    default: "Perfecto, tu cita {cita} sigue en pie. ¡Te esperamos!",
  },
  {
    id: "reschedule_intro",
    label: "Horarios para mover una cita",
    hint: "Frase que va antes de la lista de horarios cuando el cliente quiere cambiar su cita.",
    variables: [],
    default: "Claro, estos son los horarios disponibles para mover tu cita:",
  },
  {
    id: "reschedule_declined",
    label: "El cliente deja su cita como está",
    hint: "Se manda cuando, al ver los horarios, decide no moverla.",
    variables: [],
    default: "Listo, tu cita se queda como está.",
  },
  {
    id: "payment_link_intro",
    label: "Mensaje con el link de pago (envío automático)",
    hint: "Va antes del link cuando el sistema lo manda solo al entrar el trato a la etapa de cobro (Ajustes → Pagos).",
    variables: ["nombre", "monto", "concepto"],
    default: "¡Listo! Aquí está tu link de pago de {monto} {concepto} 🙌",
  },
];

const ids = FIXED_MESSAGES.map((m) => m.id) as [FixedMessageId, ...FixedMessageId[]];

/** Lo que se guarda: solo lo que el negocio cambió. */
export const fixedMessagesSchema = z.record(z.enum(ids), z.string().max(600)).default({});
export type FixedMessages = z.infer<typeof fixedMessagesSchema>;

export function parseFixedMessages(raw: unknown): FixedMessages {
  // Las llaves que ya no existen (mensajes retirados) se ignoran: no deben invalidar los demás textos del negocio.
  const known: Record<string, unknown> = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if ((ids as string[]).includes(k)) known[k] = v;
    }
  }
  const r = fixedMessagesSchema.safeParse(known);
  return r.success ? r.data : {};
}

/**
 * Adjuntos de los mensajes DEL SISTEMA (por id): salen junto con el texto cuando el código manda ese mensaje
 * (imagen, PDF, enlace, producto, perfil o lugar). Un id que no aparece = sin adjuntos.
 */
export const fixedAttachmentsSchema = z.record(z.enum(ids), attachmentsSchema).default({});
export type FixedAttachments = z.infer<typeof fixedAttachmentsSchema>;

/** Lee lo guardado: solo ids conocidos y adjuntos válidos; basura o nulo = sin adjuntos (jamás tumba un turno). */
export function parseFixedAttachments(raw: unknown): FixedAttachments {
  const out: FixedAttachments = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (!(ids as string[]).includes(k)) continue;
      const list = parseAttachments(v);
      if (list.length > 0) out[k as FixedMessageId] = list;
    }
  }
  return out;
}

export function fixedAttachmentsOf(attachments: FixedAttachments, id: FixedMessageId): Attachment[] {
  return attachments[id] ?? [];
}

/** El texto con las líneas que generan los adjuntos (enlaces, ficha del producto, lugar) debajo. */
export function withExtraLines(text: string, lines: string[]): string {
  return lines.length > 0 ? `${text}\n\n${lines.join("\n\n")}` : text;
}

export function defOf(id: FixedMessageId): FixedMessageDef {
  return FIXED_MESSAGES.find((m) => m.id === id)!;
}

/** Mensajes propios del negocio: un título (cuándo usarlo) y el texto exacto que el agente manda. */
const customMessageSchema = z.object({
  id: z.string().min(1).max(40),
  title: z.string().trim().min(1).max(80),
  text: z.string().trim().min(1).max(1000),
  /** Adjuntos que salen junto con el texto: archivos, enlaces, productos, perfiles y lugares. */
  attachments: attachmentsSchema.optional(),
});
export const customMessagesSchema = z.array(customMessageSchema).max(30);
export type CustomMessage = z.infer<typeof customMessageSchema>;

export function parseCustomMessages(raw: unknown): CustomMessage[] {
  const r = customMessagesSchema.safeParse(raw ?? []);
  return r.success ? r.data : [];
}

/**
 * Los mensajes del sistema que solo existen por las citas (confirmar cancelación, mover…): TODO lo de citas vive en
 * Negocio → Agenda, así que se editan ahí y no en Agente → Mensajes fijos.
 */
export const APPOINTMENT_FIXED_MESSAGES: readonly FixedMessageId[] = [
  "cancel_confirm",
  "cancel_kept",
  "reschedule_intro",
  "reschedule_declined",
];

/**
 * Guarda SOLO un grupo de mensajes del sistema sobre lo último que hay guardado. Los mensajes del sistema se editan en dos
 * pantallas (los de cita en Negocio → Agenda, el resto en Agente → Mensajes fijos) y viven en el mismo registro: cada
 * pantalla manda únicamente sus ids y conserva los de la otra tal como están guardados, así una pantalla vieja no pisa
 * a la otra. Un id del grupo que viene vacío o ausente se quita (vuelve al texto de siempre).
 */
export function mergeFixedGroup<T>(
  latest: Partial<Record<FixedMessageId, T>>,
  mine: Partial<Record<FixedMessageId, T>>,
  group: readonly FixedMessageId[]
): Partial<Record<FixedMessageId, T>> {
  const out: Partial<Record<FixedMessageId, T>> = { ...latest };
  for (const id of group) {
    const v = mine[id];
    const empty = v === undefined || v === null || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && v.length === 0);
    if (empty) delete out[id];
    else out[id] = v;
  }
  return out;
}

/** Los mensajes del sistema que NO son de cita: los que se editan en Agente → Mensajes fijos. */
export const NON_APPOINTMENT_FIXED_MESSAGES: readonly FixedMessageId[] = FIXED_MESSAGES.map((m) => m.id).filter(
  (id) => !APPOINTMENT_FIXED_MESSAGES.includes(id)
);

/** El texto del negocio, o el de siempre si lo dejó vacío. */
export function messageTemplate(messages: FixedMessages, id: FixedMessageId): string {
  const own = messages[id]?.trim();
  return own ? own : defOf(id).default;
}

/**
 * Nombre de pila de un contacto listo para saludarlo, o "" si no hay uno real (vacío, «Contacto de Messenger»,
 * «Cliente», un teléfono). Nunca devuelve basura para una frase tipo «¡Hola {nombre}!».
 */
export function contactFirstName(name: string | null | undefined): string {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  if (!first || /^(contacto|cliente|usuario|sin)$/i.test(first) || /^[+\d]/.test(first)) return "";
  return first;
}

/**
 * Rellena `{nombre}` de un texto fijo (el saludo): sin nombre, la variable se va y la frase queda limpia
 * («¡Hola {nombre}!» → «¡Hola!», «Hola {nombre}, soy…» → «Hola, soy…»). Las demás llaves no se tocan.
 */
export function fillNombre(text: string, name: string | null | undefined): string {
  const first = contactFirstName(name);
  if (!/\{nombre\}/i.test(text)) return text;
  if (first) return text.replace(/\{nombre\}/gi, first);
  return text
    .replace(/\s*\{nombre\}/gi, "")
    .replace(/\s+([,.!?…])/g, "$1")
    .replace(/¡\s*,\s*/g, "¡")
    .replace(/,\s*([!.?…])/g, "$1")
    .replace(/ {2,}/g, " ")
    .trim();
}

/** Rellena {variables}; una que no existe queda vacía (nunca se deja la llave a la vista del cliente). */
export function renderMessage(template: string, vars: Record<string, string> = {}): string {
  return template
    .replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "")
    .replace(/ +\n/g, "\n")
    .replace(/ {2,}/g, " ")
    .trim();
}

export function fixedMessage(messages: FixedMessages, id: FixedMessageId, vars: Record<string, string> = {}): string {
  return renderMessage(messageTemplate(messages, id), vars);
}

/**
 * ¿Los textos de «confirmar cancelación» y «horarios para mover» se pueden reconocer después? El flujo sabe en qué
 * paso va leyendo lo último que se le escribió al cliente, así que esos dos deben empezar con una frase fija de
 * al menos 12 letras antes de cualquier {variable}. Devuelve un mensaje de error o null.
 */
export function validateRecognizable(id: FixedMessageId, text: string): string | null {
  if (!["cancel_confirm", "reschedule_intro"].includes(id)) return null;
  const t = text.trim();
  if (!t) return null;
  const literal = t.split("{")[0]!.trim();
  return literal.length >= 12 ? null : "Debe empezar con una frase de al menos 12 letras antes de cualquier {variable}.";
}
