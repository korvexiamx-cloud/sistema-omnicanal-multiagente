import { z } from "zod";

/** Tickets de soporte — tipos, etiquetas y esquemas compartidos por servidor y pantalla. */

export const TICKET_STATUSES = ["abierto", "en_proceso", "resuelto", "cerrado"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  abierto: "Abierto",
  en_proceso: "En proceso",
  resuelto: "Resuelto",
  cerrado: "Cerrado",
};

export const PRIORITIES = ["baja", "media", "alta", "urgente"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABEL: Record<Priority, string> = {
  baja: "Baja",
  media: "Media",
  alta: "Alta",
  urgente: "Urgente",
};

export type TicketDto = {
  id: string;
  number: number;
  title: string;
  description: string | null;
  status: TicketStatus;
  priority: Priority;
  source: "manual" | "ai";
  contactId: string | null;
  contactName: string | null;
  conversationId: string | null;
  assignedToUserId: string | null;
  assignedToName: string | null;
  createdByUserId: string | null;
  createdByName: string | null;
  dueDate: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type TicketCommentDto = {
  id: string;
  authorUserId: string | null;
  authorName: string | null;
  body: string;
  createdAt: string;
};

export type TicketEventDto = {
  id: string;
  actorUserId: string | null;
  actorName: string | null;
  kind: string;
  fromValue: string | null;
  toValue: string | null;
  createdAt: string;
};

export const ticketCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4000).nullish(),
  contactId: z.string().min(1).nullish(),
  conversationId: z.string().min(1).nullish(),
  priority: z.enum(PRIORITIES).optional(),
  assignedToUserId: z.string().min(1).nullish(),
  dueDate: z.string().datetime().nullish(),
});

export const ticketPatchSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(4000).nullish(),
  status: z.enum(TICKET_STATUSES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  assignedToUserId: z.string().min(1).nullish(),
  dueDate: z.string().datetime().nullish(),
});

/** Una frase del historial: «Estado: Abierto → Resuelto». */
export function describeTicketEvent(e: Pick<TicketEventDto, "kind" | "fromValue" | "toValue">): string {
  const st = (v: string | null) => (v ? TICKET_STATUS_LABEL[v as TicketStatus] ?? v : "—");
  const pr = (v: string | null) => (v ? PRIORITY_LABEL[v as Priority] ?? v : "—");
  switch (e.kind) {
    case "created":
      return "Ticket creado";
    case "status":
      return `Estado: ${st(e.fromValue)} → ${st(e.toValue)}`;
    case "priority":
      return `Prioridad: ${pr(e.fromValue)} → ${pr(e.toValue)}`;
    case "assignee":
      return `Responsable: ${e.fromValue ?? "sin asignar"} → ${e.toValue ?? "sin asignar"}`;
    case "title":
      return "Título editado";
    case "due":
      return "Fecha límite cambiada";
    default:
      return e.kind;
  }
}
