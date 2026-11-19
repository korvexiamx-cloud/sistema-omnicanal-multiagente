"use client";

import type { ReactNode } from "react";
import { CollapsibleSection } from "@/components/ui/collapsible-section";

/**
 * Tarjeta contraíble con las medidas estándar del CRM (las de Agente → Comportamiento). Es CollapsibleSection con
 * otro nombre: `description` se ignora a propósito (las notas explicativas ya no se muestran) y `summary` es solo
 * para un dato de estado («Activada», «3 de 20 activas», un total).
 */
export function CollapsibleCard({
  title,
  summary,
  defaultOpen = false,
  children,
}: {
  title: ReactNode;
  summary?: ReactNode;
  description?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <CollapsibleSection title={title} summary={summary} defaultOpen={defaultOpen}>
      {children}
    </CollapsibleSection>
  );
}
