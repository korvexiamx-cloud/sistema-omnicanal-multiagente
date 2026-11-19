import { z } from "zod";

/**
 * Avisos por Telegram al equipo: qué eventos avisan y a quién. Un aviso llega a quien tenga su Telegram ID guardado
 * (Agente de IA → Modo staff) y el negocio tenga su bot conectado. Módulo puro: lo usan la API, la pantalla y el servidor.
 */

export type NotifyEventId =
  | "booking"
  | "booking_cancelled"
  | "booking_moved"
  | "payment"
  | "handoff"
  | "new_contact"
  | "deal_won"
  | "ticket"
  | "booking_out_of_range"
  | "comments_pending"
  | "handoff_pending";

export const NOTIFY_EVENTS: { id: NotifyEventId; label: string; hint: string; group: "Citas" | "Clientes y ventas" | "Atención" }[] = [
  { id: "booking", group: "Citas", label: "Se agenda una cita", hint: "Cuando un cliente (o tú) agenda una cita nueva." },
  { id: "booking_cancelled", group: "Citas", label: "Se cancela una cita", hint: "Cuando una cita se cancela (por el cliente, el agente o el equipo)." },
  { id: "booking_moved", group: "Citas", label: "Se reagenda una cita", hint: "Cuando una cita cambia de día, de hora o de persona." },
  { id: "booking_out_of_range", group: "Citas", label: "Intentan agendar fuera de horario", hint: "Cuando un cliente pide un día cerrado o una hora fuera de tu horario (para que decidas si abres horario extra)." },
  { id: "payment", group: "Clientes y ventas", label: "Un cliente paga", hint: "Cuando se confirma un pago (link de cobro) o se registra uno manual." },
  { id: "deal_won", group: "Clientes y ventas", label: "Se gana un trato", hint: "Cuando un contacto pasa a CLIENTE." },
  { id: "new_contact", group: "Clientes y ventas", label: "Escribe un cliente nuevo", hint: "Cuando alguien que no estaba en el CRM te escribe por primera vez." },
  { id: "handoff", group: "Atención", label: "Un cliente necesita ayuda", hint: "Cuando el agente pasa una conversación a una persona." },
  { id: "ticket", group: "Atención", label: "Se crea un ticket", hint: "Cuando se registra un ticket nuevo (a mano o por el agente)." },
  { id: "comments_pending", group: "Atención", label: "Comentarios sin responder", hint: "Cuando hay comentarios de Facebook o Instagram sin respuesta pasadas unas horas (máximo un aviso cada 6 horas)." },
  { id: "handoff_pending", group: "Atención", label: "Chat entregado sin atender", hint: "Cuando un chat que el agente pasó a una persona lleva horas sin respuesta (máximo un aviso cada 6 horas)." },
];

const eventSchema = z.object({
  enabled: z.boolean().default(true),
  /** El propietario del negocio. */
  owner: z.boolean().default(true),
  /** Quien atiende ese caso (la persona de la cita, o a quien está asignado el chat; si es un equipo, todo el equipo). */
  assigned: z.boolean().default(true),
  /** Además, estos equipos completos. */
  teamIds: z.array(z.string().max(80)).max(50).default([]),
  /** Además, estas personas (id de usuario). */
  userIds: z.array(z.string().max(80)).max(200).default([]),
});

export type NotifyEventConfig = z.infer<typeof eventSchema>;

/** Los avisos que se agregaron después arrancan APAGADOS: un negocio que ya tenía los tres de siempre no recibe más sin pedirlo. */
const optInEventSchema = eventSchema.extend({ enabled: z.boolean().default(false) });

export const notifyConfigSchema = z.object({
  booking: eventSchema.default({}),
  payment: eventSchema.default({}),
  handoff: eventSchema.default({}),
  booking_cancelled: optInEventSchema.default({}),
  booking_moved: optInEventSchema.default({}),
  new_contact: optInEventSchema.default({}),
  deal_won: optInEventSchema.default({}),
  ticket: optInEventSchema.default({}),
  booking_out_of_range: optInEventSchema.default({}),
  comments_pending: optInEventSchema.default({}),
  handoff_pending: optInEventSchema.default({}),
});

export type NotifyConfig = z.infer<typeof notifyConfigSchema>;

export function parseNotifyConfig(raw: unknown): NotifyConfig {
  const r = notifyConfigSchema.safeParse(raw ?? {});
  return r.success ? r.data : notifyConfigSchema.parse({});
}
