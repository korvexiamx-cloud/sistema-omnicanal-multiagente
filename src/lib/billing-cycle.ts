export type BillingCycle = "semanal" | "mensual" | "anual" | "dias" | "vitalicio";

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

