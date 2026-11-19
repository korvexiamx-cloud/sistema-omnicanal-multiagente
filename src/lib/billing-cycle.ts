export type BillingCycle = "semanal" | "mensual" | "anual" | "dias" | "vitalicio";

export const CYCLE_OPTIONS: { value: BillingCycle; label: string }[] = [
  { value: "semanal", label: "Semanal" },
  { value: "mensual", label: "Mensual" },
  { value: "anual", label: "Anual" },
  { value: "dias", label: "Por días (prueba)" },
  { value: "vitalicio", label: "Vitalicio (nunca vence)" },
];

/** Interpreta un ciclo escrito en un formulario; cualquier otra cosa es «sin ciclo». */
export function parseCycle(v: string): BillingCycle | null {
  return CYCLE_OPTIONS.find((o) => o.value === v)?.value ?? null;
}

/** Fecha (YYYY-MM-DD) del próximo cobro a partir de `from`; "" si el plan nunca vence. */
export function dueDateFor(cycle: BillingCycle | null, durationDays?: number | null, from = new Date()): string {
  if (!cycle || cycle === "vitalicio") return "";
  const d = new Date(from);
  if (cycle === "semanal") d.setDate(d.getDate() + 7);
  else if (cycle === "mensual") d.setMonth(d.getMonth() + 1);
  else if (cycle === "anual") d.setFullYear(d.getFullYear() + 1);
  else if (cycle === "dias") d.setDate(d.getDate() + (durationDays ?? 7));
  return d.toISOString().slice(0, 10);
}

/** Sufijo corto del precio: "/mes", "/7 días", "vitalicio"… */
export function cycleSuffix(cycle: BillingCycle | null, durationDays?: number | null): string {
  switch (cycle) {
    case "semanal": return "/semana";
    case "mensual": return "/mes";
    case "anual": return "/año";
    case "dias": return durationDays ? `/${durationDays} día${durationDays === 1 ? "" : "s"}` : "/prueba";
    case "vitalicio": return " · vitalicio";
    default: return "";
  }
}

