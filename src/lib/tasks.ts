import type { Priority } from "@/lib/tickets";

/** Tareas del equipo — tipos y etiquetas compartidos por servidor y pantalla. */

export type TaskStatus = "pendiente" | "en_proceso" | "realizada" | "cancelada";

export const TASK_STATUSES: TaskStatus[] = ["pendiente", "en_proceso", "realizada", "cancelada"];

/** Encabezados de las columnas. `realizada` es el valor histórico de «Completada». */
export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  pendiente: "Pendientes",
  en_proceso: "En proceso",
  realizada: "Completadas",
  cancelada: "Canceladas",
};

/** Etiqueta en singular (selector de estado de una tarjeta). */
export const TASK_STATUS_SINGULAR: Record<TaskStatus, string> = {
  pendiente: "Pendiente",
  en_proceso: "En proceso",
  realizada: "Completada",
  cancelada: "Cancelada",
};

/** Una tarea abierta (sin terminar ni cancelar). */
export const isOpenTask = (s: TaskStatus) => s === "pendiente" || s === "en_proceso";

export type TaskDto = {
  id: string;
  /** Opcional: una tarea interna puede no ser de ningún contacto. */
  contactId: string | null;
  contactName: string | null;
  title: string;
  description: string | null;
  dueDate: string | null;
  status: TaskStatus;
  priority: Priority;
  ticketId: string | null;
  ticketNumber: number | null;
  leadId: string | null;
  conversationId: string | null;
  createdByUserId: string;
  assignedToUserId: string | null;
  assignedToName: string | null;
  createdAt: string;
  updatedAt: string;
};
