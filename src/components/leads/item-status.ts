import type { LeadItemStatus } from "@/lib/types";

/** Colores del estado de un servicio del historial (una sola fuente: cajón del trato y Contactos). */
export const TONO_ESTADO: Record<LeadItemStatus, string> = {
  interesado: "border-warning-soft bg-warning-tint text-warning-text",
  agendado: "border-brand bg-brand-tint text-brand-text",
  comprado: "border-success-soft bg-success-tint text-success-text",
  cancelado: "border-border bg-secondary text-text-3",
};

export function fechaCorta(iso: string): string {
  return new Date(iso).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
}
