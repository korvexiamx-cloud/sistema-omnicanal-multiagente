"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Sección contraíble compacta (una sola línea cuando está cerrada): título + resumen de una frase + flecha. Para
 * pantallas con varias tarjetas largas (Canales, Modo staff) donde lo que se busca es el resumen, no el detalle.
 */
export function CollapsibleSection({
  title,
  summary,
  defaultOpen = false,
  className,
  children,
}: {
  title: ReactNode;
  /** Una frase con el estado actual; se ve aun con la sección cerrada. */
  summary?: ReactNode;
  defaultOpen?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={cn("rounded-lg border border-border-strong bg-card shadow-sm", className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-start justify-between gap-3 p-6 text-left"
      >
        <span className="min-w-0">
          <span className="block font-semibold uppercase leading-snug tracking-tight">{title}</span>
          {summary && <span className="mt-1.5 block truncate text-sm text-muted-foreground">{summary}</span>}
        </span>
        <ChevronDown className={cn("mt-1 h-5 w-5 shrink-0 text-text-3 transition-transform", open && "rotate-180")} />
      </button>
      {open && <div className="space-y-3 border-t p-6">{children}</div>}
    </section>
  );
}
