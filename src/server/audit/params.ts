import { AUDIT_ACTIONS, AUDIT_HIDDEN_ACTIONS, type AuditCategory } from "@/lib/audit-format";
import type { AuditFilter } from "./log";

/** Filtros de la bitácora desde la URL: `from`/`to` (AAAA-MM-DD), `category` y `actor` (id de usuario). */
export function parseAuditFilter(params: URLSearchParams): AuditFilter {
  const filter: AuditFilter = {};
  const from = params.get("from");
  const to = params.get("to");
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) filter.from = new Date(`${from}T00:00:00`);
  // El día final entra completo.
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) filter.to = new Date(`${to}T23:59:59.999`);
  const category = params.get("category") as AuditCategory | null;
  if (category) {
    const actions = Object.entries(AUDIT_ACTIONS)
      .filter(([, m]) => m.category === category)
      .map(([k]) => k);
    // Una categoría sin acciones conocidas no debe traer todo: se pide una acción que no existe.
    filter.actions = actions.length > 0 ? actions : ["__ninguna__"];
  }
  if (!category) filter.excludeActions = AUDIT_HIDDEN_ACTIONS;
  const actor = params.get("actor");
  if (actor) filter.actorUserId = actor;
  return filter;
}
