"use client";

import { cn } from "@/lib/utils";
import type { PriorityValue } from "@/lib/types";
import { PRIORITY_LABELS } from "@/server/leads/priority";

const TONO: Record<PriorityValue, string> = {
  alta: "border-danger-soft bg-danger-tint text-danger-text",
  media: "border-warning-soft bg-warning-tint text-warning-text",
  baja: "border-border bg-secondary text-text-2",
};

/** Etiqueta de prioridad (automática). Solo se pinta cuando el trato tiene una. */
export function PriorityBadge({ value }: { value: PriorityValue }) {
  return (
    <span
      className={cn(
        "rounded-full border px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide",
        TONO[value]
      )}
    >
      {PRIORITY_LABELS[value]}
    </span>
  );
}
